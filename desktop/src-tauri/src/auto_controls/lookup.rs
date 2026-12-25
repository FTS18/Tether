use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::warn;

use crate::auto_controls::genre::is_likely_non_game;
use crate::auto_controls::parser::parse_controls_from_lines;
use crate::domain::{ButtonHints, MacroCombo};

const CACHE_FILENAME: &str = "lookup_cache.json";
const NEGATIVE_TTL_SECS: f64 = 86_400.0;
const BREAKER_THRESHOLD: u32 = 3;
const BREAKER_COOLDOWN_SECS: u64 = 300;

static TITLE_STRIP_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)\s*[-|]\s*(dx11|dx12|vulkan|64-bit|x64).*$").expect("title re"));
static STEM_STRIP_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)[_\-\s]*(x64|win64|shipping|retail|dx12|dx11)$").expect("stem re")
});
static TEMPLATE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\{\{[^{}]*\}\}").expect("template re"));
static LINK_ALIAS_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\[\[([^\]|]+)\|([^\]]+)\]\]").expect("alias re"));
static LINK_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\[\[([^\]]+)\]\]").expect("link re"));

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookupCacheEntry {
    pub process_name: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub found: bool,
    pub fetched_at: f64,
    #[serde(default)]
    pub source_url: String,
    #[serde(default)]
    pub button_hints: Option<ButtonHints>,
    #[serde(default)]
    pub tips: Vec<String>,
    #[serde(default)]
    pub pending_macros: Vec<MacroCombo>,
}

struct BreakerState {
    failures: u32,
    open_until: Option<Instant>,
}

pub struct AutoLookupCache {
    path: PathBuf,
    timeout: Duration,
    entries: RwLock<HashMap<String, LookupCacheEntry>>,
    breaker: RwLock<BreakerState>,
}

fn unix_now() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn clean_query(process_name: &str, window_title: &str) -> String {
    let trimmed = window_title.trim();
    if trimmed.len() >= 3 {
        return TITLE_STRIP_RE
            .replace(trimmed, "")
            .chars()
            .take(80)
            .collect();
    }
    let stem = Path::new(process_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    STEM_STRIP_RE.replace(&stem, "").trim().to_string()
}

fn extract_wiki_lines(wikitext: &str) -> Vec<String> {
    wikitext
        .lines()
        .filter_map(|raw| {
            let s1 = TEMPLATE_RE.replace_all(raw, " ");
            let s2 = LINK_ALIAS_RE.replace_all(&s1, "$2");
            let s3 = LINK_RE.replace_all(&s2, "$1");
            let cleaned = s3.replace('\'', "").trim_matches(|c: char| " *|".contains(c)).to_string();
            if cleaned.is_empty() { None } else { Some(cleaned) }
        })
        .collect()
}

impl AutoLookupCache {
    pub fn new(data_dir: &Path, timeout_secs: u64) -> Self {
        let path = data_dir.join(CACHE_FILENAME);
        let entries = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<HashMap<String, LookupCacheEntry>>(&s).ok())
            .unwrap_or_default();
        Self {
            path,
            timeout: Duration::from_secs(timeout_secs.max(2)),
            entries: RwLock::new(entries),
            breaker: RwLock::new(BreakerState {
                failures: 0,
                open_until: None,
            }),
        }
    }

    pub fn get(&self, process_name: &str) -> Option<LookupCacheEntry> {
        let key = process_name.trim().to_lowercase();
        if key.is_empty() {
            return None;
        }
        let guard = self.entries.read().ok()?;
        let entry = guard.get(&key)?.clone();
        if !entry.found && (unix_now() - entry.fetched_at) > NEGATIVE_TTL_SECS {
            return None;
        }
        Some(entry)
    }

    pub fn count(&self) -> usize {
        self.entries.read().map(|m| m.len()).unwrap_or(0)
    }

    fn breaker_open(&self) -> bool {
        self.breaker
            .read()
            .ok()
            .and_then(|b| b.open_until)
            .map(|until| Instant::now() < until)
            .unwrap_or(false)
    }

    pub fn should_lookup(&self, process_name: &str) -> bool {
        let key = process_name.trim().to_lowercase();
        if key.is_empty() || is_likely_non_game(&key) || self.breaker_open() {
            return false;
        }
        self.get(&key).is_none()
    }

    pub fn record(&self, entry: LookupCacheEntry) {
        if let Ok(mut guard) = self.entries.write() {
            guard.insert(entry.process_name.trim().to_lowercase(), entry);
            if let Some(parent) = self.path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let tmp = self.path.with_extension("tmp");
            if let Ok(json) = serde_json::to_string_pretty(&*guard) {
                if fs::write(&tmp, json).is_ok() {
                    let _ = fs::rename(&tmp, &self.path);
                }
            }
        }
    }

    pub async fn lookup_game(
        &self,
        process_name: &str,
        window_title: &str,
        force: bool,
    ) -> Option<LookupCacheEntry> {
        if process_name.trim().is_empty() || is_likely_non_game(process_name) {
            return None;
        }
        if !force {
            if let Some(cached) = self.get(process_name) {
                return Some(cached);
            }
        }
        if self.breaker_open() {
            return None;
        }
        let query = clean_query(process_name, window_title);
        if query.len() < 2 {
            return None;
        }

        let client = reqwest::Client::builder().timeout(self.timeout).build().ok()?;
        let search_resp = client
            .get("https://www.pcgamingwiki.com/w/api.php")
            .query(&[("action", "opensearch"), ("search", query.as_str()), ("limit", "1"), ("format", "json")])
            .send()
            .await;

        let search_json: Value = match search_resp {
            Ok(r) => match r.json().await {
                Ok(v) => v,
                Err(_) => return self.note_failure(),
            },
            Err(_) => return self.note_failure(),
        };

        let page_title = search_json
            .get(1)
            .and_then(|v| v.get(0))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let page_url = search_json
            .get(3)
            .and_then(|v| v.get(0))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        if page_title.is_empty() {
            let miss = LookupCacheEntry {
                process_name: process_name.to_string(),
                title: query,
                found: false,
                fetched_at: unix_now(),
                source_url: String::new(),
                button_hints: None,
                tips: Vec::new(),
                pending_macros: Vec::new(),
            };
            self.record(miss.clone());
            return Some(miss);
        }

        let parse_resp = client
            .get("https://www.pcgamingwiki.com/w/api.php")
            .query(&[
                ("action", "parse"),
                ("page", page_title.as_str()),
                ("prop", "wikitext"),
                ("format", "json"),
            ])
            .send()
            .await;

        let parse_json: Value = match parse_resp {
            Ok(r) => match r.json().await {
                Ok(v) => v,
                Err(_) => return self.note_failure(),
            },
            Err(_) => return self.note_failure(),
        };

        let wikitext = parse_json["parse"]["wikitext"]["*"].as_str().unwrap_or("");
        let parsed = parse_controls_from_lines(&extract_wiki_lines(wikitext));
        if let Ok(mut b) = self.breaker.write() {
            b.failures = 0;
            b.open_until = None;
        }
        let entry = LookupCacheEntry {
            process_name: process_name.to_string(),
            title: page_title,
            found: parsed.matched_count >= 2 || !parsed.tips.is_empty(),
            fetched_at: unix_now(),
            source_url: page_url,
            button_hints: if parsed.matched_count > 0 { Some(parsed.hints) } else { None },
            tips: parsed.tips,
            pending_macros: parsed.pending_macros,
        };
        self.record(entry.clone());
        Some(entry)
    }

    fn note_failure(&self) -> Option<LookupCacheEntry> {
        if let Ok(mut b) = self.breaker.write() {
            b.failures += 1;
            if b.failures >= BREAKER_THRESHOLD {
                b.open_until = Some(Instant::now() + Duration::from_secs(BREAKER_COOLDOWN_SECS));
                warn!("Auto-lookup circuit breaker opened for {}s", BREAKER_COOLDOWN_SECS);
            }
        }
        None
    }
}
