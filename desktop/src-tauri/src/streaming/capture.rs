use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;
use uuid::Uuid;

use crate::streaming::pipelines::{has_ffmpeg, CREATE_NO_WINDOW};

pub async fn capture_screen_png(
    output_idx: u32,
    scale_width: Option<u32>,
    crop_bottom_ratio: Option<f32>,
) -> Option<PathBuf> {
    if !has_ffmpeg() {
        return None;
    }
    let out_path = std::env::temp_dir().join(format!("tether_scan_{}.png", Uuid::new_v4().simple()));

    for backend in ["ddagrab", "gdigrab"] {
        let mut filters: Vec<String> = Vec::new();
        if backend == "ddagrab" {
            filters.push("hwdownload".to_string());
            filters.push("format=bgra".to_string());
        }
        if let Some(ratio) = crop_bottom_ratio {
            if (0.1..1.0).contains(&ratio) {
                filters.push(format!("crop=iw:ih*{ratio:.3}:0:ih*{:.3}", 1.0 - ratio));
            }
        }
        if let Some(w) = scale_width {
            filters.push(format!("scale=min(iw\\,{w}):-2"));
        }

        let mut cmd = Command::new("ffmpeg");
        cmd.creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .args(["-hide_banner", "-loglevel", "error", "-y"]);

        if backend == "ddagrab" {
            cmd.args(["-filter_complex", &format!("ddagrab=output_idx={output_idx}:framerate=15")]);
        } else {
            cmd.args(["-f", "gdigrab", "-framerate", "15", "-i", "desktop"]);
        }
        if !filters.is_empty() {
            cmd.args(["-vf", &filters.join(",")]);
        }
        cmd.args(["-frames:v", "1"]).arg(&out_path);

        if let Ok(mut child) = cmd.spawn() {
            match tokio::time::timeout(Duration::from_secs(5), child.wait()).await {
                Ok(Ok(status)) if status.success() => {
                    if let Ok(meta) = tokio::fs::metadata(&out_path).await {
                        if meta.len() > 100 {
                            return Some(out_path);
                        }
                    }
                }
                _ => {
                    let _ = child.kill().await;
                }
            }
        }
    }

    let _ = tokio::fs::remove_file(&out_path).await;
    None
}
