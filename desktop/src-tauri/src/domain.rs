use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const DEFAULT_SLOT_COLORS: [(u8, &str); 4] = [
    (1, "#5ca9e6"),
    (2, "#e0705e"),
    (3, "#5ec28f"),
    (4, "#e5b25d"),
];

pub fn default_slot_color(slot: u8) -> String {
    DEFAULT_SLOT_COLORS
        .iter()
        .find(|(n, _)| *n == slot)
        .map(|(_, c)| (*c).to_string())
        .unwrap_or_else(|| "#5ca9e6".to_string())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ControllerType {
    Xbox360,
    Ds4,
    Kbm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LayoutKind {
    Standard,
    Fighting,
    Racing,
    Retro,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SlotStatus {
    Empty,
    Connected,
    Reconnecting,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DriverKind {
    Vigem,
    Kbm,
    Noop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HintSource {
    Manual,
    UserOverride,
    Scanned,
    SteamInput,
    ConfigParser,
    LookupCache,
    GenreAuto,
    Preset,
    Fallback,
}

impl HintSource {
    pub fn label(self) -> &'static str {
        match self {
            Self::Manual => "Manual",
            Self::UserOverride => "Edited",
            Self::Scanned => "Scanned",
            Self::SteamInput => "Steam Input",
            Self::ConfigParser => "Config",
            Self::LookupCache => "Auto · Lookup",
            Self::GenreAuto => "Auto · Genre",
            Self::Preset => "Verified",
            Self::Fallback => "Standard",
        }
    }

    pub fn priority(self) -> u8 {
        match self {
            Self::Manual => 0,
            Self::UserOverride => 1,
            Self::Scanned => 2,
            Self::SteamInput => 3,
            Self::ConfigParser => 4,
            Self::Preset => 5,
            Self::LookupCache => 6,
            Self::GenreAuto => 7,
            Self::Fallback => 8,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ControlContext {
    #[default]
    Gameplay,
    Menu,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ButtonName {
    South,
    East,
    West,
    North,
    Lb,
    Rb,
    Back,
    Start,
    Guide,
    Ls,
    Rs,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct StickState {
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub y: f32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TouchPointInput {
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub y: f32,
    #[serde(default)]
    pub click: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct InputSnapshot {
    #[serde(default)]
    pub buttons: Vec<ButtonName>,
    #[serde(default)]
    pub left_stick: StickState,
    #[serde(default)]
    pub right_stick: StickState,
    #[serde(default)]
    pub lt: f32,
    #[serde(default)]
    pub rt: f32,
    #[serde(default)]
    pub gyro: Option<[f32; 3]>,
    #[serde(default)]
    pub accel: Option<[f32; 3]>,
    #[serde(default)]
    pub touch: Option<TouchPointInput>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ForegroundWindowInfo {
    pub process_name: String,
    pub window_title: String,
    pub exe_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverStatus {
    pub kind: DriverKind,
    pub available: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlotSnapshot {
    pub slot: u8,
    pub status: SlotStatus,
    pub controller_type: ControllerType,
    pub profile_id: String,
    pub color: String,
    pub reserved: bool,
    pub client_id: Option<String>,
    pub client_label: Option<String>,
    pub driver_kind: DriverKind,
    pub active_buttons: Vec<ButtonName>,
    pub last_input_at: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileFeatures {
    #[serde(default = "default_true")]
    pub left_stick: bool,
    #[serde(default = "default_true")]
    pub right_stick: bool,
    #[serde(default = "default_true")]
    pub dpad: bool,
    #[serde(default = "default_true")]
    pub triggers_analog: bool,
    #[serde(default = "default_true")]
    pub shoulders: bool,
    #[serde(default = "default_quad")]
    pub face_buttons: String,
    #[serde(default = "default_true")]
    pub system_buttons: bool,
    #[serde(default = "default_true")]
    pub stick_clicks: bool,
}

fn default_true() -> bool {
    true
}

fn default_quad() -> String {
    "quad".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ButtonLabels {
    pub south: String,
    pub east: String,
    pub west: String,
    pub north: String,
    pub lb: String,
    pub rb: String,
    pub lt: String,
    pub rt: String,
    pub back: String,
    pub start: String,
    pub guide: String,
    pub ls: String,
    pub rs: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonHints {
    #[serde(default)]
    pub south: String,
    #[serde(default)]
    pub east: String,
    #[serde(default)]
    pub west: String,
    #[serde(default)]
    pub north: String,
    #[serde(default)]
    pub lb: String,
    #[serde(default)]
    pub rb: String,
    #[serde(default)]
    pub lt: String,
    #[serde(default)]
    pub rt: String,
    #[serde(default)]
    pub back: String,
    #[serde(default)]
    pub start: String,
    #[serde(default)]
    pub guide: String,
    #[serde(default)]
    pub ls: String,
    #[serde(default)]
    pub rs: String,
    #[serde(default)]
    pub dpad: String,
    #[serde(default)]
    pub left_stick: String,
    #[serde(default)]
    pub right_stick: String,
}

impl ButtonHints {
    pub fn default_menu() -> Self {
        Self {
            south: "Confirm".into(),
            east: "Back".into(),
            west: "Options".into(),
            north: "Info".into(),
            lb: "Prev Tab".into(),
            rb: "Next Tab".into(),
            lt: "Page Up".into(),
            rt: "Page Down".into(),
            back: "Filter".into(),
            start: "Close Menu".into(),
            guide: "Guide".into(),
            ls: "Jump".into(),
            rs: "Scroll".into(),
            dpad: "Navigate".into(),
            left_stick: "Navigate".into(),
            right_stick: "Scroll".into(),
        }
    }

    pub fn merge(&self, over: Option<&ButtonHints>) -> Self {
        let Some(o) = over else {
            return self.clone();
        };
        let pick = |base: &str, ov: &str| -> String {
            let t = ov.trim();
            if t.is_empty() { base.to_string() } else { t.to_string() }
        };
        Self {
            south: pick(&self.south, &o.south),
            east: pick(&self.east, &o.east),
            west: pick(&self.west, &o.west),
            north: pick(&self.north, &o.north),
            lb: pick(&self.lb, &o.lb),
            rb: pick(&self.rb, &o.rb),
            lt: pick(&self.lt, &o.lt),
            rt: pick(&self.rt, &o.rt),
            back: pick(&self.back, &o.back),
            start: pick(&self.start, &o.start),
            guide: pick(&self.guide, &o.guide),
            ls: pick(&self.ls, &o.ls),
            rs: pick(&self.rs, &o.rs),
            dpad: pick(&self.dpad, &o.dpad),
            left_stick: pick(&self.left_stick, &o.left_stick),
            right_stick: pick(&self.right_stick, &o.right_stick),
        }
    }

    pub fn set_by_key(&mut self, key: &str, value: &str) -> bool {
        let max_len = match key {
            "dpad" | "leftStick" | "rightStick" => 40,
            _ => 32,
        };
        let cleaned: String = value.trim().chars().take(max_len).collect();
        match key {
            "south" => self.south = cleaned,
            "east" => self.east = cleaned,
            "west" => self.west = cleaned,
            "north" => self.north = cleaned,
            "lb" => self.lb = cleaned,
            "rb" => self.rb = cleaned,
            "lt" => self.lt = cleaned,
            "rt" => self.rt = cleaned,
            "back" => self.back = cleaned,
            "start" => self.start = cleaned,
            "guide" => self.guide = cleaned,
            "ls" => self.ls = cleaned,
            "rs" => self.rs = cleaned,
            "dpad" => self.dpad = cleaned,
            "leftStick" => self.left_stick = cleaned,
            "rightStick" => self.right_stick = cleaned,
            _ => return false,
        }
        true
    }

    pub fn non_empty_count(&self) -> usize {
        [
            &self.south,
            &self.east,
            &self.west,
            &self.north,
            &self.lb,
            &self.rb,
            &self.lt,
            &self.rt,
            &self.back,
            &self.start,
            &self.guide,
            &self.ls,
            &self.rs,
            &self.dpad,
            &self.left_stick,
            &self.right_stick,
        ]
        .iter()
        .filter(|s| !s.trim().is_empty())
        .count()
    }

    pub fn from_map(map: &HashMap<String, String>) -> Self {
        let mut out = Self::default();
        for (k, v) in map {
            out.set_by_key(k, v);
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroCombo {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub buttons: Vec<ButtonName>,
    #[serde(default)]
    pub lt: f32,
    #[serde(default)]
    pub rt: f32,
    #[serde(default)]
    pub right_stick_y: f32,
    #[serde(default = "default_hold_ms")]
    pub hold_ms: u32,
}

fn default_hold_ms() -> u32 {
    160
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControllerProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub controller_type: ControllerType,
    pub layout_kind: LayoutKind,
    #[serde(default)]
    pub match_patterns: Vec<String>,
    pub features: ProfileFeatures,
    pub button_labels: ButtonLabels,
    #[serde(default)]
    pub button_hints: ButtonHints,
    #[serde(default)]
    pub menu_hints: Option<ButtonHints>,
    #[serde(default)]
    pub tips: Vec<String>,
    #[serde(default)]
    pub combos: Vec<MacroCombo>,
    #[serde(default)]
    pub built_in: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameBinding {
    pub id: String,
    pub pattern: String,
    pub profile_id: String,
    #[serde(default)]
    pub controller_type: Option<ControllerType>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub button_hints: Option<ButtonHints>,
    #[serde(default)]
    pub menu_hints: Option<ButtonHints>,
    #[serde(default)]
    pub tips: Option<Vec<String>>,
    #[serde(default)]
    pub combos: Option<Vec<MacroCombo>>,
    #[serde(default)]
    pub pending_macros: Vec<MacroCombo>,
    #[serde(default = "default_override_source")]
    pub source: HintSource,
    #[serde(default = "default_one")]
    pub confidence: f32,
}

fn default_override_source() -> HintSource {
    HintSource::UserOverride
}

fn default_one() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBindingRequest {
    pub pattern: String,
    pub profile_id: String,
    #[serde(default)]
    pub controller_type: Option<ControllerType>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub button_hints: Option<ButtonHints>,
    #[serde(default)]
    pub menu_hints: Option<ButtonHints>,
    #[serde(default)]
    pub tips: Option<Vec<String>>,
    #[serde(default)]
    pub combos: Option<Vec<MacroCombo>>,
    #[serde(default)]
    pub pending_macros: Vec<MacroCombo>,
    #[serde(default = "default_override_source")]
    pub source: HintSource,
    #[serde(default = "default_one")]
    pub confidence: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedProfile {
    pub profile: ControllerProfile,
    pub controller_type: ControllerType,
    pub matched_by: Option<String>,
    pub process_name: String,
    pub window_title: String,
    pub auto_mode: bool,
    pub source: HintSource,
    pub source_label: String,
    pub confidence: f32,
    pub context_mode: ControlContext,
    pub button_hints: ButtonHints,
    pub menu_hints: Option<ButtonHints>,
    pub tips: Vec<String>,
    pub combos: Vec<MacroCombo>,
    pub pending_macros: Vec<MacroCombo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptPulseItem {
    pub key: String,
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    Join {
        #[serde(rename = "clientId")]
        client_id: String,
        #[serde(default = "default_client_label")]
        label: String,
        #[serde(rename = "preferredSlot", default)]
        preferred_slot: Option<u8>,
        #[serde(rename = "controllerType", default)]
        controller_type: Option<ControllerType>,
        #[serde(rename = "profileId", default)]
        profile_id: Option<String>,
        #[serde(default)]
        pin: Option<String>,
    },
    Input {
        seq: i64,
        state: InputSnapshot,
    },
    Ping {
        ts: f64,
    },
    SetPreferences {
        #[serde(rename = "controllerType", default)]
        controller_type: Option<ControllerType>,
        #[serde(rename = "profileId", default)]
        profile_id: Option<String>,
        #[serde(rename = "followAuto", default)]
        follow_auto: Option<bool>,
    },
}

fn default_client_label() -> String {
    "Phone Controller".to_string()
}
