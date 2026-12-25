use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use tracing::warn;
use uuid::Uuid;

use crate::domain::{ControllerProfile, CreateBindingRequest, GameBinding};

const DEFAULT_PROFILES_JSON: &str = include_str!("../../../server/app/data/default_profiles.json");
const BINDINGS_FILENAME: &str = "user_bindings.json";

pub struct ProfileStore {
    bindings_path: PathBuf,
    profiles: Vec<ControllerProfile>,
    bindings: RwLock<Vec<GameBinding>>,
}

impl ProfileStore {
    pub fn new(data_dir: &Path) -> Self {
        let _ = fs::create_dir_all(data_dir);
        let profiles: Vec<ControllerProfile> =
            serde_json::from_str(DEFAULT_PROFILES_JSON).unwrap_or_default();
        let bindings_path = data_dir.join(BINDINGS_FILENAME);
        let bindings = load_bindings(&bindings_path);
        Self {
            bindings_path,
            profiles,
            bindings: RwLock::new(bindings),
        }
    }

    pub fn list_profiles(&self) -> Vec<ControllerProfile> {
        self.profiles.clone()
    }

    pub fn get_profile(&self, profile_id: &str) -> Result<ControllerProfile, String> {
        self.profiles
            .iter()
            .find(|p| p.id == profile_id)
            .cloned()
            .ok_or_else(|| format!("Profile '{profile_id}' not found."))
    }

    pub fn list_bindings(&self) -> Vec<GameBinding> {
        self.bindings.read().map(|b| b.clone()).unwrap_or_default()
    }

    pub fn upsert_binding(&self, req: CreateBindingRequest) -> Result<GameBinding, String> {
        if !self.profiles.iter().any(|p| p.id == req.profile_id) {
            return Err(format!("Profile '{}' not found.", req.profile_id));
        }
        let pattern = req.pattern.trim().to_string();
        if pattern.len() < 2 {
            return Err("Binding pattern must be at least 2 characters.".to_string());
        }
        let needle = pattern.to_lowercase();
        let label = if req.label.trim().is_empty() {
            pattern.clone()
        } else {
            req.label.trim().to_string()
        };

        let mut list = self
            .bindings
            .write()
            .map_err(|_| "Bindings lock poisoned".to_string())?;
        if let Some(existing) = list.iter_mut().find(|b| b.pattern.to_lowercase() == needle) {
            existing.pattern = pattern;
            existing.profile_id = req.profile_id;
            existing.controller_type = req.controller_type;
            existing.label = label;
            existing.button_hints = req.button_hints;
            existing.menu_hints = req.menu_hints;
            existing.tips = req.tips;
            existing.combos = req.combos;
            existing.pending_macros = req.pending_macros;
            existing.source = req.source;
            existing.confidence = req.confidence;
            let snapshot = existing.clone();
            persist_bindings(&self.bindings_path, &list);
            return Ok(snapshot);
        }

        let created = GameBinding {
            id: Uuid::new_v4().simple().to_string()[..10].to_string(),
            pattern,
            profile_id: req.profile_id,
            controller_type: req.controller_type,
            label,
            button_hints: req.button_hints,
            menu_hints: req.menu_hints,
            tips: req.tips,
            combos: req.combos,
            pending_macros: req.pending_macros,
            source: req.source,
            confidence: req.confidence,
        };
        list.push(created.clone());
        persist_bindings(&self.bindings_path, &list);
        Ok(created)
    }

    pub fn delete_binding(&self, binding_id: &str) -> bool {
        let Ok(mut list) = self.bindings.write() else {
            return false;
        };
        let before = list.len();
        list.retain(|b| b.id != binding_id);
        if list.len() == before {
            return false;
        }
        persist_bindings(&self.bindings_path, &list);
        true
    }
}

fn load_bindings(path: &Path) -> Vec<GameBinding> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    match serde_json::from_str::<Vec<GameBinding>>(&raw) {
        Ok(items) => items,
        Err(err) => {
            warn!("Failed to parse {}: {}", path.display(), err);
            Vec::new()
        }
    }
}

fn persist_bindings(path: &Path, items: &[GameBinding]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("tmp");
    if let Ok(json) = serde_json::to_string_pretty(items) {
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}
