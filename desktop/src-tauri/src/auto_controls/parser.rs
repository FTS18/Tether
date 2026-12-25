use std::collections::{HashMap, HashSet};

use once_cell::sync::Lazy;
use regex::Regex;
use serde_json::Value;

use crate::domain::{ButtonHints, ButtonName, MacroCombo, PromptPulseItem};

static SINGLE_PAIR_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)^(?:\[\s*)?(left stick click|right stick click|left stick|right stick|l stick|r stick|ls click|rs click|d-pad|dpad|triangle|circle|square|cross|options|select|share|guide|start|menu|view|back|xbox|lb|rb|lt|rt|l1|r1|l2|r2|l3|r3|ls|rs|a|b|x|y|ps)(?:\s*\]\s*[:=\-\x{2013}\x{2014}|]*\s*|\s*[:=\-\x{2013}\x{2014}|]+\s*)(.{2,40})$",
    )
    .expect("valid single pair regex")
});

static COMBO_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)^(lt|rt|l2|r2|lb|rb|l1|r1)\s*\+\s*(a|b|x|y|cross|circle|square|triangle)\s*[:=\-]+\s*(.{2,36})$",
    )
    .expect("valid combo regex")
});

static HUD_PROMPT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)(?:\[\s*|\(\s*|\b)(lb|rb|lt|rt|l1|r1|l2|r2|l3|r3|a|b|x|y)(?:\]|\)|\s+)\s*([A-Za-z][A-Za-z /'\-]{1,20})",
    )
    .expect("valid hud prompt regex")
});

static NON_SLUG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"[^a-z0-9]+").expect("slug regex"));

const NOISE_WORDS: &[&str] = &[
    "the", "and", "for", "to", "of", "in", "on", "is", "it", "or", "as", "at", "be", "by", "no",
    "ok", "if", "my", "an",
];

pub fn token_to_hint_key(token: &str) -> Option<&'static str> {
    match token.trim().to_lowercase().as_str() {
        "a" | "cross" => Some("south"),
        "b" | "circle" => Some("east"),
        "x" | "square" => Some("west"),
        "y" | "triangle" => Some("north"),
        "lb" | "l1" => Some("lb"),
        "rb" | "r1" => Some("rb"),
        "lt" | "l2" => Some("lt"),
        "rt" | "r2" => Some("rt"),
        "view" | "select" | "share" | "back" => Some("back"),
        "menu" | "start" | "options" => Some("start"),
        "xbox" | "guide" | "ps" => Some("guide"),
        "l3" | "ls click" | "left stick click" => Some("ls"),
        "r3" | "rs click" | "right stick click" => Some("rs"),
        "d-pad" | "dpad" => Some("dpad"),
        "ls" | "left stick" | "l stick" => Some("leftStick"),
        "rs" | "right stick" | "r stick" => Some("rightStick"),
        _ => None,
    }
}

fn hint_key_to_button(key: &str) -> Option<ButtonName> {
    match key {
        "south" => Some(ButtonName::South),
        "east" => Some(ButtonName::East),
        "west" => Some(ButtonName::West),
        "north" => Some(ButtonName::North),
        "lb" => Some(ButtonName::Lb),
        "rb" => Some(ButtonName::Rb),
        "back" => Some(ButtonName::Back),
        "start" => Some(ButtonName::Start),
        "guide" => Some(ButtonName::Guide),
        "ls" => Some(ButtonName::Ls),
        "rs" => Some(ButtonName::Rs),
        _ => None,
    }
}

fn clean_action(value: &str, limit: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c: char| " .,:;-|!".contains(c));
    trimmed.chars().take(limit).collect()
}

#[derive(Debug, Clone)]
pub struct ParsedControls {
    pub hints: ButtonHints,
    pub tips: Vec<String>,
    pub pending_macros: Vec<MacroCombo>,
    pub matched_count: usize,
}

pub fn parse_controls_from_lines(lines: &[String]) -> ParsedControls {
    let mut hints_map: HashMap<String, String> = HashMap::new();
    let mut tips: Vec<String> = Vec::new();
    let mut seen_tips: HashSet<String> = HashSet::new();
    let mut pending_macros: Vec<MacroCombo> = Vec::new();

    for raw in lines {
        let line = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.len() < 4 {
            continue;
        }

        if let Some(caps) = COMBO_RE.captures(&line) {
            let mod_tok = caps.get(1).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
            let btn_tok = caps.get(2).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
            let action = caps
                .get(3)
                .map(|m| clean_action(m.as_str(), 24))
                .unwrap_or_default();
            if !action.is_empty() && pending_macros.len() < 8 {
                if let Some(btn_name) = token_to_hint_key(&btn_tok).and_then(hint_key_to_button) {
                    let mut buttons = Vec::new();
                    if !matches!(mod_tok.as_str(), "lt" | "rt" | "l2" | "r2") {
                        if let Some(mb) = token_to_hint_key(&mod_tok).and_then(hint_key_to_button) {
                            buttons.push(mb);
                        }
                    }
                    buttons.push(btn_name);
                    let slug = NON_SLUG_RE
                        .replace_all(&action.to_lowercase(), "-")
                        .trim_matches('-')
                        .chars()
                        .take(24)
                        .collect::<String>();
                    pending_macros.push(MacroCombo {
                        id: format!(
                            "scan-{}-{}",
                            if slug.is_empty() { "combo" } else { &slug },
                            pending_macros.len()
                        ),
                        label: action.chars().take(16).collect(),
                        buttons,
                        lt: if matches!(mod_tok.as_str(), "lt" | "l2") { 1.0 } else { 0.0 },
                        rt: if matches!(mod_tok.as_str(), "rt" | "r2") { 1.0 } else { 0.0 },
                        right_stick_y: 0.0,
                        hold_ms: 220,
                    });
                }
            }
            let tip = format!("{} + {}: {action}", mod_tok.to_uppercase(), btn_tok.to_uppercase());
            if seen_tips.insert(tip.to_lowercase()) && tips.len() < 10 {
                tips.push(tip);
            }
            continue;
        }

        let Some(caps) = SINGLE_PAIR_RE.captures(&line) else {
            continue;
        };
        let token = caps.get(1).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
        let Some(hint_key) = token_to_hint_key(&token) else {
            continue;
        };
        let limit = if matches!(hint_key, "dpad" | "leftStick" | "rightStick") { 40 } else { 32 };
        let action = caps
            .get(2)
            .map(|m| clean_action(m.as_str(), limit))
            .unwrap_or_default();
        if action.is_empty() || NOISE_WORDS.contains(&action.to_lowercase().as_str()) {
            continue;
        }
        hints_map.entry(hint_key.to_string()).or_insert_with(|| action.clone());
        let tip = format!("{}: {action}", token.to_uppercase());
        if seen_tips.insert(tip.to_lowercase()) && tips.len() < 10 {
            tips.push(tip);
        }
    }

    let matched_count = hints_map.len();
    ParsedControls {
        hints: ButtonHints::from_map(&hints_map),
        tips,
        pending_macros,
        matched_count,
    }
}

pub fn parse_controls_from_structured(payload: &Value) -> ParsedControls {
    let mut hints_map: HashMap<String, String> = HashMap::new();
    if let Some(obj) = payload.get("buttonHints").and_then(Value::as_object) {
        for (k, v) in obj {
            if let Some(text) = v.as_str() {
                let limit = if matches!(k.as_str(), "dpad" | "leftStick" | "rightStick") {
                    40
                } else {
                    32
                };
                let cleaned = clean_action(text, limit);
                if !cleaned.is_empty() {
                    hints_map.insert(k.clone(), cleaned);
                }
            }
        }
    }
    let mut tips = Vec::new();
    if let Some(arr) = payload.get("tips").and_then(Value::as_array) {
        for item in arr.iter().take(10) {
            if let Some(s) = item.as_str() {
                let t = s.trim();
                if !t.is_empty() {
                    tips.push(t.chars().take(80).collect());
                }
            }
        }
    }
    let matched_count = hints_map.len();
    ParsedControls {
        hints: ButtonHints::from_map(&hints_map),
        tips,
        pending_macros: Vec::new(),
        matched_count,
    }
}

pub fn extract_live_prompts(lines: &[String]) -> Vec<PromptPulseItem> {
    let mut found = Vec::new();
    let mut seen: HashSet<&'static str> = HashSet::new();
    for line in lines {
        for caps in HUD_PROMPT_RE.captures_iter(line) {
            let tok = caps.get(1).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
            let label = caps
                .get(2)
                .map(|m| clean_action(m.as_str(), 18))
                .unwrap_or_default();
            let first = label.split(' ').next().unwrap_or("").to_lowercase();
            if label.len() < 3 || NOISE_WORDS.contains(&first.as_str()) {
                continue;
            }
            let Some(key) = token_to_hint_key(&tok) else {
                continue;
            };
            if seen.insert(key) {
                found.push(PromptPulseItem {
                    key: key.to_string(),
                    label,
                });
                if found.len() >= 4 {
                    return found;
                }
            }
        }
    }
    found
}
