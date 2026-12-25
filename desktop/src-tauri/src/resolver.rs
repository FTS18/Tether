use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use crate::auto_controls::configs::{parse_game_config, read_steam_app_name, ParsedConfigResult};
use crate::auto_controls::genre::classify_genre;
use crate::auto_controls::lookup::AutoLookupCache;
use crate::domain::{
    ButtonHints, ControlContext, ControllerProfile, ControllerType, ForegroundWindowInfo,
    GameBinding, HintSource, ResolvedProfile,
};
use crate::store::ProfileStore;

const FALLBACK_PROFILE_ID: &str = "xbox-standard";

fn apply_context(
    gameplay: &ButtonHints,
    profile_menu: Option<&ButtonHints>,
    binding_menu: Option<&ButtonHints>,
    context: ControlContext,
) -> ButtonHints {
    if context == ControlContext::Menu {
        let base = profile_menu
            .cloned()
            .unwrap_or_else(ButtonHints::default_menu);
        return base.merge(binding_menu);
    }
    gameplay.clone()
}

pub struct ProfileResolver {
    store: Arc<ProfileStore>,
    lookup_cache: Arc<AutoLookupCache>,
    config_cache: RwLock<HashMap<(String, String), Option<ParsedConfigResult>>>,
    steam_name_cache: RwLock<HashMap<String, String>>,
}

impl ProfileResolver {
    pub fn new(store: Arc<ProfileStore>, lookup_cache: Arc<AutoLookupCache>) -> Self {
        Self {
            store,
            lookup_cache,
            config_cache: RwLock::new(HashMap::new()),
            steam_name_cache: RwLock::new(HashMap::new()),
        }
    }

    fn get_config(&self, window: &ForegroundWindowInfo) -> Option<ParsedConfigResult> {
        let key = (
            window.process_name.to_lowercase(),
            window.exe_path.to_lowercase(),
        );
        if key.0.is_empty() && key.1.is_empty() {
            return None;
        }
        if let Ok(guard) = self.config_cache.read() {
            if let Some(hit) = guard.get(&key) {
                return hit.clone();
            }
        }
        let parsed = parse_game_config(&window.process_name, &window.exe_path);
        if let Ok(mut guard) = self.config_cache.write() {
            guard.insert(key, parsed.clone());
        }
        parsed
    }

    fn get_steam_name(&self, exe_path: &str) -> String {
        if exe_path.is_empty() {
            return String::new();
        }
        let key = exe_path.to_lowercase();
        if let Ok(guard) = self.steam_name_cache.read() {
            if let Some(hit) = guard.get(&key) {
                return hit.clone();
            }
        }
        let name = read_steam_app_name(exe_path);
        if let Ok(mut guard) = self.steam_name_cache.write() {
            guard.insert(key, name.clone());
        }
        name
    }

    fn find_preset(&self, haystack: &str) -> Option<(ControllerProfile, String)> {
        for profile in self.store.list_profiles() {
            for pat in &profile.match_patterns {
                let needle = pat.to_lowercase();
                if !needle.is_empty() && haystack.contains(&needle) {
                    let matched = pat.clone();
                    return Some((profile, matched));
                }
            }
        }
        None
    }

    fn find_best_binding(&self, haystack: &str) -> Option<GameBinding> {
        let mut matches: Vec<GameBinding> = self
            .store
            .list_bindings()
            .into_iter()
            .filter(|b| {
                let n = b.pattern.to_lowercase();
                !n.is_empty() && haystack.contains(&n)
            })
            .collect();
        matches.sort_by_key(|b| b.source.priority());
        matches.into_iter().next()
    }

    pub fn resolve(
        &self,
        window: &ForegroundWindowInfo,
        manual_profile_id: Option<&str>,
        manual_controller_type: Option<ControllerType>,
        context_mode: ControlContext,
    ) -> ResolvedProfile {
        let fallback = self
            .store
            .get_profile(FALLBACK_PROFILE_ID)
            .unwrap_or_else(|_| self.store.list_profiles()[0].clone());

        if let Some(pid) = manual_profile_id {
            let profile = self.store.get_profile(pid).unwrap_or_else(|_| fallback.clone());
            let ctype = manual_controller_type.unwrap_or(profile.controller_type);
            let hints = apply_context(&profile.button_hints, profile.menu_hints.as_ref(), None, context_mode);
            return ResolvedProfile {
                controller_type: ctype,
                matched_by: Some("manual".to_string()),
                process_name: window.process_name.clone(),
                window_title: window.window_title.clone(),
                auto_mode: false,
                source: HintSource::Manual,
                source_label: HintSource::Manual.label().to_string(),
                confidence: 1.0,
                context_mode,
                button_hints: hints,
                menu_hints: profile.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
                tips: profile.tips.clone(),
                combos: profile.combos.clone(),
                pending_macros: Vec::new(),
                profile,
            };
        }

        let haystack = format!("{} {}", window.process_name, window.window_title)
            .trim()
            .to_lowercase();

        if !haystack.is_empty() {
            if let Some(binding) = self.find_best_binding(&haystack) {
                let profile = self
                    .store
                    .get_profile(&binding.profile_id)
                    .unwrap_or_else(|_| fallback.clone());
                let ctype = binding.controller_type.unwrap_or(profile.controller_type);
                let gp = profile.button_hints.merge(binding.button_hints.as_ref());
                let hints = apply_context(
                    &gp,
                    profile.menu_hints.as_ref(),
                    binding.menu_hints.as_ref(),
                    context_mode,
                );
                return ResolvedProfile {
                    controller_type: ctype,
                    matched_by: Some(format!("binding:{}", binding.pattern)),
                    process_name: window.process_name.clone(),
                    window_title: window.window_title.clone(),
                    auto_mode: true,
                    source: binding.source,
                    source_label: binding.source.label().to_string(),
                    confidence: binding.confidence,
                    context_mode,
                    button_hints: hints,
                    menu_hints: binding
                        .menu_hints
                        .or_else(|| profile.menu_hints.clone())
                        .or_else(|| Some(ButtonHints::default_menu())),
                    tips: binding.tips.unwrap_or_else(|| profile.tips.clone()),
                    combos: binding.combos.unwrap_or_else(|| profile.combos.clone()),
                    pending_macros: binding.pending_macros,
                    profile,
                };
            }
        }

        let preset_match = if haystack.is_empty() {
            None
        } else {
            self.find_preset(&haystack)
        };

        if let Some(cfg) = self.get_config(window) {
            let base = preset_match
                .as_ref()
                .map(|(p, _)| p.clone())
                .unwrap_or_else(|| fallback.clone());
            let gp = base.button_hints.merge(Some(&cfg.hints));
            let hints = apply_context(&gp, base.menu_hints.as_ref(), None, context_mode);
            return ResolvedProfile {
                controller_type: manual_controller_type.unwrap_or(base.controller_type),
                matched_by: Some(cfg.matched_by),
                process_name: window.process_name.clone(),
                window_title: window.window_title.clone(),
                auto_mode: true,
                source: cfg.source,
                source_label: cfg.source.label().to_string(),
                confidence: cfg.confidence,
                context_mode,
                button_hints: hints,
                menu_hints: base.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
                tips: if cfg.tips.is_empty() { base.tips.clone() } else { cfg.tips },
                combos: base.combos.clone(),
                pending_macros: Vec::new(),
                profile: base,
            };
        }

        if let Some((profile, pat)) = preset_match {
            let hints = apply_context(&profile.button_hints, profile.menu_hints.as_ref(), None, context_mode);
            return ResolvedProfile {
                controller_type: manual_controller_type.unwrap_or(profile.controller_type),
                matched_by: Some(format!("preset:{pat}")),
                process_name: window.process_name.clone(),
                window_title: window.window_title.clone(),
                auto_mode: true,
                source: HintSource::Preset,
                source_label: HintSource::Preset.label().to_string(),
                confidence: 0.92,
                context_mode,
                button_hints: hints,
                menu_hints: profile.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
                tips: profile.tips.clone(),
                combos: profile.combos.clone(),
                pending_macros: Vec::new(),
                profile,
            };
        }

        let steam_name = self.get_steam_name(&window.exe_path);
        let genre = classify_genre(
            &window.process_name,
            &window.window_title,
            &window.exe_path,
            &steam_name,
        );
        let base = genre
            .as_ref()
            .and_then(|g| self.store.get_profile(g.profile_id).ok())
            .unwrap_or_else(|| fallback.clone());

        if !window.process_name.is_empty() {
            if let Some(cached) = self.lookup_cache.get(&window.process_name) {
                if cached.found {
                    let gp = base.button_hints.merge(cached.button_hints.as_ref());
                    let hints = apply_context(&gp, base.menu_hints.as_ref(), None, context_mode);
                    return ResolvedProfile {
                        controller_type: manual_controller_type.unwrap_or(base.controller_type),
                        matched_by: Some(format!(
                            "lookup:{}",
                            if cached.title.is_empty() { &cached.process_name } else { &cached.title }
                        )),
                        process_name: window.process_name.clone(),
                        window_title: window.window_title.clone(),
                        auto_mode: true,
                        source: HintSource::LookupCache,
                        source_label: HintSource::LookupCache.label().to_string(),
                        confidence: 0.78,
                        context_mode,
                        button_hints: hints,
                        menu_hints: base.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
                        tips: if cached.tips.is_empty() { base.tips.clone() } else { cached.tips },
                        combos: base.combos.clone(),
                        pending_macros: cached.pending_macros,
                        profile: base,
                    };
                }
            }
        }

        if let Some(g) = genre {
            let hints = apply_context(&base.button_hints, base.menu_hints.as_ref(), None, context_mode);
            return ResolvedProfile {
                controller_type: manual_controller_type.unwrap_or(base.controller_type),
                matched_by: Some(format!("genre:{}", g.reason)),
                process_name: window.process_name.clone(),
                window_title: window.window_title.clone(),
                auto_mode: true,
                source: HintSource::GenreAuto,
                source_label: HintSource::GenreAuto.label().to_string(),
                confidence: g.confidence,
                context_mode,
                button_hints: hints,
                menu_hints: base.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
                tips: base.tips.clone(),
                combos: base.combos.clone(),
                pending_macros: Vec::new(),
                profile: base,
            };
        }

        let hints = apply_context(&fallback.button_hints, fallback.menu_hints.as_ref(), None, context_mode);
        ResolvedProfile {
            controller_type: manual_controller_type.unwrap_or(fallback.controller_type),
            matched_by: None,
            process_name: window.process_name.clone(),
            window_title: window.window_title.clone(),
            auto_mode: true,
            source: HintSource::Fallback,
            source_label: HintSource::Fallback.label().to_string(),
            confidence: 0.25,
            context_mode,
            button_hints: hints,
            menu_hints: fallback.menu_hints.clone().or_else(|| Some(ButtonHints::default_menu())),
            tips: fallback.tips.clone(),
            combos: fallback.combos.clone(),
            pending_macros: Vec::new(),
            profile: fallback,
        }
    }
}
