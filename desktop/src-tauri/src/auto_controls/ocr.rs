use std::path::Path;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use image::{GenericImageView, Luma};
use serde_json::{json, Value};
use tracing::warn;
use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::BitmapDecoder;
use windows::Media::Ocr::OcrEngine;
use windows::Storage::{FileAccessMode, StorageFile};

use crate::config::{Settings, VisionProviderMode};

#[derive(Debug, Clone)]
pub struct OcrResult {
    pub provider: String,
    pub lines: Vec<String>,
    pub structured: Option<Value>,
    pub error: Option<String>,
}

const VISION_PROMPT: &str = "Extract game controller mappings shown in this screenshot. \
Return JSON only with keys: buttonHints (keys: south, east, west, north, lb, rb, lt, rt, \
back, start, guide, ls, rs, dpad, leftStick, rightStick) and tips (array of concise \
'BTN: Action' strings, max 10).";

pub fn describe_ocr_provider(settings: &Settings) -> &'static str {
    match settings.vision_provider {
        VisionProviderMode::Gemini if !settings.gemini_api_key.is_empty() => "gemini_vision",
        VisionProviderMode::OpenAi if !settings.openai_api_key.is_empty() => "openai_vision",
        VisionProviderMode::Ollama => "ollama_vision",
        _ => "windows_ocr",
    }
}

/// Optional grayscale + contrast boost copy so dark translucent game menus read sharper in WinRT OCR.
fn preprocess_for_ocr(src: &Path) -> Option<std::path::PathBuf> {
    let img = image::open(src).ok()?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    let mut gray = img.to_luma8();
    // Mild contrast stretch lifts dim button legends off dark UI backgrounds.
    for px in gray.pixels_mut() {
        let v = px[0] as f32;
        let boosted = ((v - 110.0) * 1.35 + 128.0).clamp(0.0, 255.0) as u8;
        *px = Luma([boosted]);
    }
    let out = src.with_extension("ocr.png");
    gray.save(&out).ok()?;
    Some(out)
}

fn run_windows_ocr_sync(image_path: &Path) -> OcrResult {
    let boosted = preprocess_for_ocr(image_path);
    let target = boosted.as_deref().unwrap_or(image_path);
    let result = recognize_winrt(target);
    if let Some(tmp) = boosted {
        let _ = std::fs::remove_file(tmp);
    }
    match result {
        Ok(lines) => OcrResult {
            provider: "windows_ocr".to_string(),
            lines,
            structured: None,
            error: None,
        },
        Err(err) => OcrResult {
            provider: "windows_ocr".to_string(),
            lines: Vec::new(),
            structured: None,
            error: Some(err),
        },
    }
}

fn recognize_winrt(image_path: &Path) -> Result<Vec<String>, String> {
    let full = std::fs::canonicalize(image_path)
        .unwrap_or_else(|_| image_path.to_path_buf())
        .to_string_lossy()
        .to_string();
    // Strip Windows extended-length prefix \\?\ which StorageFile rejects.
    let clean = full.strip_prefix(r"\\?\").unwrap_or(&full);
    let hpath = HSTRING::from(clean);

    let file = StorageFile::GetFileFromPathAsync(&hpath)
        .and_then(|op| op.get())
        .map_err(|e| format!("StorageFile failed: {e}"))?;
    let stream = file
        .OpenAsync(FileAccessMode::Read)
        .and_then(|op| op.get())
        .map_err(|e| format!("OpenAsync failed: {e}"))?;
    let decoder = BitmapDecoder::CreateAsync(&stream)
        .and_then(|op| op.get())
        .map_err(|e| format!("BitmapDecoder failed: {e}"))?;
    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .and_then(|op| op.get())
        .map_err(|e| format!("GetSoftwareBitmapAsync failed: {e}"))?;

    let engine = OcrEngine::TryCreateFromUserProfileLanguages().or_else(|_| {
        let lang = Language::CreateLanguage(&HSTRING::from("en-US"))?;
        OcrEngine::TryCreateFromLanguage(&lang)
    })
    .map_err(|e| format!("OcrEngine init failed: {e}"))?;

    let ocr_res = engine
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.get())
        .map_err(|e| format!("RecognizeAsync failed: {e}"))?;
    let lines_view = ocr_res
        .Lines()
        .map_err(|e| format!("Lines() failed: {e}"))?;

    let mut lines = Vec::new();
    for line in lines_view {
        if let Ok(text) = line.Text() {
            let trimmed = text.to_string_lossy().trim().to_string();
            if !trimmed.is_empty() {
                lines.push(trimmed);
            }
        }
    }
    Ok(lines)
}

async fn run_vision_api(image_path: &Path, settings: &Settings) -> Option<OcrResult> {
    if settings.vision_provider == VisionProviderMode::None {
        return None;
    }
    let bytes = tokio::fs::read(image_path).await.ok()?;
    let b64 = BASE64.encode(bytes);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .ok()?;

    let res: Result<OcrResult, String> = match settings.vision_provider {
        VisionProviderMode::Gemini if !settings.gemini_api_key.is_empty() => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={}",
                settings.gemini_api_key
            );
            let body = json!({
                "contents": [{ "parts": [
                    { "text": VISION_PROMPT },
                    { "inlineData": { "mimeType": "image/png", "data": b64 } }
                ]}],
                "generationConfig": { "responseMimeType": "application/json" }
            });
            match client.post(url).json(&body).send().await {
                Ok(resp) => match resp.json::<Value>().await {
                    Ok(v) => v["candidates"][0]["content"]["parts"][0]["text"]
                        .as_str()
                        .and_then(|t| serde_json::from_str::<Value>(t).ok())
                        .map(|structured| OcrResult {
                            provider: "gemini_vision".to_string(),
                            lines: Vec::new(),
                            structured: Some(structured),
                            error: None,
                        })
                        .ok_or_else(|| "Unexpected Gemini JSON".to_string()),
                    Err(e) => Err(e.to_string()),
                },
                Err(e) => Err(e.to_string()),
            }
        }
        VisionProviderMode::OpenAi if !settings.openai_api_key.is_empty() => {
            let body = json!({
                "model": "gpt-4o-mini",
                "response_format": { "type": "json_object" },
                "messages": [{ "role": "user", "content": [
                    { "type": "text", "text": VISION_PROMPT },
                    { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{b64}") } }
                ]}]
            });
            match client
                .post("https://api.openai.com/v1/chat/completions")
                .bearer_auth(&settings.openai_api_key)
                .json(&body)
                .send()
                .await
            {
                Ok(resp) => match resp.json::<Value>().await {
                    Ok(v) => v["choices"][0]["message"]["content"]
                        .as_str()
                        .and_then(|t| serde_json::from_str::<Value>(t).ok())
                        .map(|structured| OcrResult {
                            provider: "openai_vision".to_string(),
                            lines: Vec::new(),
                            structured: Some(structured),
                            error: None,
                        })
                        .ok_or_else(|| "Unexpected OpenAI JSON".to_string()),
                    Err(e) => Err(e.to_string()),
                },
                Err(e) => Err(e.to_string()),
            }
        }
        VisionProviderMode::Ollama => {
            let url = format!("{}/api/generate", settings.ollama_url.trim_end_matches('/'));
            let body = json!({
                "model": settings.ollama_model,
                "prompt": VISION_PROMPT,
                "images": [b64],
                "format": "json",
                "stream": false
            });
            match client.post(url).json(&body).send().await {
                Ok(resp) => match resp.json::<Value>().await {
                    Ok(v) => v["response"]
                        .as_str()
                        .and_then(|t| serde_json::from_str::<Value>(t).ok())
                        .map(|structured| OcrResult {
                            provider: "ollama_vision".to_string(),
                            lines: Vec::new(),
                            structured: Some(structured),
                            error: None,
                        })
                        .ok_or_else(|| "Unexpected Ollama JSON".to_string()),
                    Err(e) => Err(e.to_string()),
                },
                Err(e) => Err(e.to_string()),
            }
        }
        _ => return None,
    };

    match res {
        Ok(ok) => Some(ok),
        Err(err) => {
            warn!("Vision API failed, falling back to Windows OCR: {err}");
            None
        }
    }
}

pub async fn analyze_image(image_path: &Path, settings: &Settings, allow_vision: bool) -> OcrResult {
    if allow_vision {
        if let Some(vision) = run_vision_api(image_path, settings).await {
            return vision;
        }
    }
    let path_owned = image_path.to_path_buf();
    tokio::task::spawn_blocking(move || run_windows_ocr_sync(&path_owned))
        .await
        .unwrap_or_else(|e| OcrResult {
            provider: "windows_ocr".to_string(),
            lines: Vec::new(),
            structured: None,
            error: Some(format!("OCR task panicked: {e}")),
        })
}
