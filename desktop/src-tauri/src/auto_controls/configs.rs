use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use once_cell::sync::Lazy;
use regex::Regex;

use crate::auto_controls::parser::parse_controls_from_lines;
use crate::domain::{ButtonHints, HintSource};

const MAX_CONFIG_BYTES: u64 = 262_144;

static VDF_PAIR_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#""([^"]{1,64})"\s+"([^"]{1,80})""#).expect("vdf regex"));
static INI_ACTION_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?i)ActionName="?([A-Za-z0-9_ ]{2,28})"?.*Key=Gamepad_([A-Za-z_]+)"#)
        .expect("ini regex")
});

#[derive(Debug, Clone)]
pub struct ParsedConfigResult {
    pub source: HintSource,
    pub matched_by: String,
    pub hints: ButtonHints,
    pub tips: Vec<String>,
    pub confidence: f32,
}

fn read_bounded(path: &Path) -> String {
    let Ok(meta) = fs::metadata(path) else {
        return String::new();
    };
    if !meta.is_file() || meta.len() > MAX_CONFIG_BYTES {
        return String::new();
    }
    fs::read_to_string(path).unwrap_or_default()
}

pub fn read_steam_app_name(exe_path: &str) -> String {
    if exe_path.is_empty() {
        return String::new();
    }
    let Some(root) = Path::new(exe_path).parent() else {
        return String::new();
    };
    let root_lower = root.to_string_lossy().to_lowercase();
    for anc in root.ancestors().take(6) {
        let name_ok = anc
            .file_name()
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case("common"))
            .unwrap_or(false);
        let parent = anc.parent();
        let parent_ok = parent
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case("steamapps"))
            .unwrap_or(false);
        if !name_ok || !parent_ok {
            continue;
        }
        if let Some(steamapps) = parent {
            if let Ok(entries) = fs::read_dir(steamapps) {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                        continue;
                    }
                    let text = read_bounded(&entry.path());
                    let mut pairs = HashMap::new();
                    for cap in VDF_PAIR_RE.captures_iter(&text) {
                        pairs.insert(cap[1].to_string(), cap[2].to_string());
                    }
                    if let Some(dir) = pairs.get("installdir") {
                        if !dir.is_empty() && root_lower.contains(&dir.to_lowercase()) {
                            return pairs.get("name").cloned().unwrap_or_default();
                        }
                    }
                }
            }
        }
    }
    String::new()
}

fn parse_steam_vdf(root: &Path) -> Option<ParsedConfigResult> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    for anc in root.ancestors().take(3) {
        if let Ok(entries) = fs::read_dir(anc) {
            for e in entries.flatten() {
                let p = e.path();
                if p.extension().and_then(|x| x.to_str()) == Some("vdf") {
                    candidates.push(p);
                }
            }
        }
        for sub in ["controller_config", "input", "steam_input"] {
            let dir = anc.join(sub);
            if let Ok(entries) = fs::read_dir(dir) {
                for e in entries.flatten().take(4) {
                    let p = e.path();
                    if p.extension().and_then(|x| x.to_str()) == Some("vdf") {
                        candidates.push(p);
                    }
                }
            }
        }
    }

    for vdf in candidates.into_iter().take(6) {
        let text = read_bounded(&vdf);
        if text.is_empty() {
            continue;
        }
        let mut hints_map = HashMap::new();
        for cap in VDF_PAIR_RE.captures_iter(&text) {
            let k = cap[1].to_lowercase().replace('_', " ");
            let v = cap[2].replace('_', " ");
            let trimmed = v.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let mapped = match k.trim() {
                "button a" | "south" => Some("south"),
                "button b" | "east" => Some("east"),
                "button x" | "west" => Some("west"),
                "button y" | "north" => Some("north"),
                "left bumper" | "lb" => Some("lb"),
                "right bumper" | "rb" => Some("rb"),
                "left trigger" | "lt" => Some("lt"),
                "right trigger" | "rt" => Some("rt"),
                _ => None,
            };
            if let Some(key) = mapped {
                hints_map.insert(key.to_string(), trimmed.chars().take(32).collect());
            }
        }
        if hints_map.len() >= 2 {
            let tips = hints_map
                .iter()
                .take(8)
                .map(|(k, v)| format!("{}: {v}", k.to_uppercase()))
                .collect();
            return Some(ParsedConfigResult {
                source: HintSource::SteamInput,
                matched_by: format!(
                    "steam_vdf:{}",
                    vdf.file_name().unwrap_or_default().to_string_lossy()
                ),
                hints: ButtonHints::from_map(&hints_map),
                tips,
                confidence: 0.9,
            });
        }
    }
    None
}

fn parse_unreal_ini(root: &Path) -> Option<ParsedConfigResult> {
    for anc in root.ancestors().take(4) {
        for rel in [
            "Config/DefaultInput.ini",
            "Saved/Config/Windows/Input.ini",
            "Input.ini",
        ] {
            let path = anc.join(rel);
            let text = read_bounded(&path);
            if text.is_empty() {
                continue;
            }
            let mut hints_map = HashMap::new();
            for cap in INI_ACTION_RE.captures_iter(&text) {
                let action = cap[1].replace('_', " ");
                let key = match &cap[2] {
                    "FaceButton_Bottom" => Some("south"),
                    "FaceButton_Right" => Some("east"),
                    "FaceButton_Left" => Some("west"),
                    "FaceButton_Top" => Some("north"),
                    "LeftShoulder" => Some("lb"),
                    "RightShoulder" => Some("rb"),
                    "LeftTrigger" => Some("lt"),
                    "RightTrigger" => Some("rt"),
                    "Special_Left" => Some("back"),
                    "Special_Right" => Some("start"),
                    "LeftThumbstick" => Some("ls"),
                    "RightThumbstick" => Some("rs"),
                    _ => None,
                };
                if let Some(k) = key {
                    hints_map
                        .entry(k.to_string())
                        .or_insert_with(|| action.trim().chars().take(32).collect());
                }
            }
            if hints_map.len() >= 2 {
                let tips = hints_map
                    .iter()
                    .take(8)
                    .map(|(k, v)| format!("{}: {v}", k.to_uppercase()))
                    .collect();
                return Some(ParsedConfigResult {
                    source: HintSource::ConfigParser,
                    matched_by: format!(
                        "unreal_ini:{}",
                        path.file_name().unwrap_or_default().to_string_lossy()
                    ),
                    hints: ButtonHints::from_map(&hints_map),
                    tips,
                    confidence: 0.85,
                });
            }
        }
    }
    None
}

fn parse_emulator_config(process_name: &str) -> Option<ParsedConfigResult> {
    let lower = process_name.to_lowercase();
    let folder = if lower.contains("retroarch") {
        "RetroArch"
    } else if lower.contains("pcsx2") {
        "PCSX2"
    } else if lower.contains("dolphin") {
        "Dolphin Emulator"
    } else if lower.contains("ppsspp") {
        "PPSSPP"
    } else {
        return None;
    };

    let mut roots = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        roots.push(PathBuf::from(appdata).join(folder));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        roots.push(PathBuf::from(profile).join("Documents").join(folder));
    }

    for base in roots {
        for fname in ["retroarch.cfg", "GCPadNew.ini", "PCSX2.ini", "controls.ini"] {
            let candidate = base.join(fname);
            let text = read_bounded(&candidate);
            if text.is_empty() {
                continue;
            }
            let lines: Vec<String> = text.lines().take(250).map(str::to_string).collect();
            let parsed = parse_controls_from_lines(&lines);
            if parsed.matched_count >= 2 {
                return Some(ParsedConfigResult {
                    source: HintSource::ConfigParser,
                    matched_by: format!("emulator:{fname}"),
                    hints: parsed.hints,
                    tips: parsed.tips,
                    confidence: 0.8,
                });
            }
        }
    }
    None
}

pub fn parse_game_config(process_name: &str, exe_path: &str) -> Option<ParsedConfigResult> {
    if !exe_path.is_empty() {
        if let Some(root) = Path::new(exe_path).parent() {
            if let Some(vdf) = parse_steam_vdf(root) {
                return Some(vdf);
            }
            if let Some(ue) = parse_unreal_ini(root) {
                return Some(ue);
            }
        }
    }
    parse_emulator_config(process_name)
}
