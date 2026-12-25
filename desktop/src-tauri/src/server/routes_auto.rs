use std::collections::HashSet;
use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::auto_controls::ocr::{analyze_image, describe_ocr_provider};
use crate::auto_controls::parser::{parse_controls_from_lines, parse_controls_from_structured};
use crate::domain::{
    ButtonHints, ControlContext, CreateBindingRequest, GameBinding, HintSource,
};
use crate::server::state::AppState;
use crate::streaming::capture::capture_screen_png;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/auto-controls/status", get(get_status))
        .route("/api/auto-controls/scan", post(scan_controls))
        .route("/api/auto-controls/override-hint", post(override_hint))
        .route("/api/auto-controls/approve-macros", post(approve_macros))
        .route("/api/auto-controls/context", post(set_context))
        .route("/api/auto-controls/watcher", post(toggle_watcher))
        .route("/api/auto-controls/lookup", post(trigger_lookup))
}

fn find_binding(state: &AppState, pattern: &str) -> Option<GameBinding> {
    let needle = pattern.trim().to_lowercase();
    state
        .profile_store
        .list_bindings()
        .into_iter()
        .find(|b| b.pattern.to_lowercase() == needle)
}

async fn get_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let active = state.active_resolved();
    Json(json!({
        "ocrEnabled": state.settings.ocr_enabled,
        "ocrProvider": describe_ocr_provider(&state.settings),
        "lookupEnabled": state.settings.auto_lookup_enabled,
        "lookupCacheCount": state.lookup_cache.count(),
        "watcherEnabled": state.prompt_watcher.is_enabled(),
        "contextMode": state.context_mode(),
        "source": active.source,
        "sourceLabel": active.source_label,
        "confidence": active.confidence,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanReq {
    #[serde(default)]
    merge: bool,
    process_name: Option<String>,
}

async fn scan_controls(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ScanReq>,
) -> impl IntoResponse {
    if !state.settings.ocr_enabled {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "detail": "OCR scanning is disabled." })),
        );
    }
    let active = state.active_resolved();
    let target = body
        .process_name
        .unwrap_or_else(|| active.process_name.clone())
        .trim()
        .to_string();
    if target.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "No active window detected. Focus the game first." })),
        );
    }

    let Some(png) = capture_screen_png(state.settings.stream_output_index, Some(1440), None).await
    else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "detail": "Screen capture failed. Check FFmpeg availability." })),
        );
    };
    let ocr = analyze_image(&png, &state.settings, true).await;
    let _ = tokio::fs::remove_file(&png).await;

    if let Some(err) = &ocr.error {
        if ocr.lines.is_empty() && ocr.structured.is_none() {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "detail": format!("OCR failed: {err}") })),
            );
        }
    }

    let parsed = match &ocr.structured {
        Some(v) => parse_controls_from_structured(v),
        None => parse_controls_from_lines(&ocr.lines),
    };

    if parsed.matched_count == 0 && parsed.tips.is_empty() {
        let sample: Vec<String> = ocr.lines.into_iter().take(10).collect();
        return (
            StatusCode::OK,
            Json(json!({
                "scanned": false,
                "provider": ocr.provider,
                "processName": target,
                "matchedCount": 0,
                "rawLineCount": sample.len(),
                "sampleLines": sample,
                "message": "No recognizable button labels found. Open Settings -> Controls and retry.",
                "active": state.active_resolved(),
            })),
        );
    }

    let existing = find_binding(&state, &target);
    let base_pid = existing
        .as_ref()
        .map(|b| b.profile_id.clone())
        .unwrap_or_else(|| active.profile.id.clone());
    let merged_hints = if body.merge {
        existing
            .as_ref()
            .and_then(|b| b.button_hints.as_ref())
            .cloned()
            .unwrap_or_default()
            .merge(Some(&parsed.hints))
    } else {
        parsed.hints
    };
    let mut tips: Vec<String> = if body.merge {
        existing
            .as_ref()
            .and_then(|b| b.tips.clone())
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    for t in parsed.tips {
        if !tips.contains(&t) && tips.len() < 10 {
            tips.push(t);
        }
    }
    let mut pending = if body.merge {
        existing
            .as_ref()
            .map(|b| b.pending_macros.clone())
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let seen_ids: HashSet<String> = pending.iter().map(|m| m.id.clone()).collect();
    for m in parsed.pending_macros {
        if !seen_ids.contains(&m.id) && pending.len() < 8 {
            pending.push(m);
        }
    }

    let req = CreateBindingRequest {
        pattern: target.clone(),
        profile_id: base_pid,
        controller_type: existing.as_ref().and_then(|b| b.controller_type),
        label: format!("{target} (Scanned)"),
        button_hints: Some(merged_hints.clone()),
        menu_hints: existing.as_ref().and_then(|b| b.menu_hints.clone()),
        tips: if tips.is_empty() { None } else { Some(tips.clone()) },
        combos: existing.as_ref().and_then(|b| b.combos.clone()),
        pending_macros: pending.clone(),
        source: HintSource::Scanned,
        confidence: (0.55 + parsed.matched_count as f32 * 0.05).min(0.95),
    };
    match state.profile_store.upsert_binding(req) {
        Ok(binding) => {
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            (
                StatusCode::OK,
                Json(json!({
                    "scanned": true,
                    "provider": ocr.provider,
                    "processName": target,
                    "matchedCount": parsed.matched_count,
                    "rawLineCount": ocr.lines.len(),
                    "hints": merged_hints,
                    "tips": tips,
                    "pendingMacros": pending,
                    "binding": binding,
                    "active": state.active_resolved(),
                })),
            )
        }
        Err(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": msg })),
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OverrideHintReq {
    process_name: String,
    key: String,
    value: String,
}

async fn override_hint(
    State(state): State<Arc<AppState>>,
    Json(body): Json<OverrideHintReq>,
) -> impl IntoResponse {
    let target = body.process_name.trim().to_string();
    let existing = find_binding(&state, &target);
    let active = state.active_resolved();
    let mut hints = existing
        .as_ref()
        .and_then(|b| b.button_hints.clone())
        .unwrap_or_else(|| active.button_hints.clone());
    if !hints.set_by_key(&body.key, &body.value) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": format!("Unsupported key '{}'", body.key) })),
        );
    }

    let req = CreateBindingRequest {
        pattern: target.clone(),
        profile_id: existing
            .as_ref()
            .map(|b| b.profile_id.clone())
            .unwrap_or_else(|| active.profile.id.clone()),
        controller_type: existing.as_ref().and_then(|b| b.controller_type),
        label: existing
            .as_ref()
            .map(|b| b.label.clone())
            .unwrap_or(target),
        button_hints: Some(hints),
        menu_hints: existing.as_ref().and_then(|b| b.menu_hints.clone()),
        tips: existing.as_ref().and_then(|b| b.tips.clone()).or(Some(active.tips)),
        combos: existing
            .as_ref()
            .and_then(|b| b.combos.clone())
            .or(Some(active.combos)),
        pending_macros: existing
            .as_ref()
            .map(|b| b.pending_macros.clone())
            .unwrap_or_default(),
        source: HintSource::UserOverride,
        confidence: 1.0,
    };
    match state.profile_store.upsert_binding(req) {
        Ok(binding) => {
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            (
                StatusCode::OK,
                Json(json!({ "binding": binding, "active": state.active_resolved() })),
            )
        }
        Err(msg) => (StatusCode::BAD_REQUEST, Json(json!({ "detail": msg }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApproveMacrosReq {
    process_name: String,
    macro_ids: Vec<String>,
}

async fn approve_macros(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ApproveMacrosReq>,
) -> impl IntoResponse {
    let Some(existing) = find_binding(&state, &body.process_name) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "No binding found for process." })),
        );
    };
    let approved: HashSet<String> = body.macro_ids.into_iter().collect();
    let mut combos = existing.combos.unwrap_or_default();
    let mut remaining = Vec::new();
    let seen: HashSet<String> = combos.iter().map(|c| c.id.clone()).collect();
    for m in existing.pending_macros {
        if approved.contains(&m.id) {
            if !seen.contains(&m.id) && combos.len() < 8 {
                combos.push(m);
            }
        } else {
            remaining.push(m);
        }
    }
    let req = CreateBindingRequest {
        pattern: existing.pattern,
        profile_id: existing.profile_id,
        controller_type: existing.controller_type,
        label: existing.label,
        button_hints: existing.button_hints.or_else(|| Some(ButtonHints::default())),
        menu_hints: existing.menu_hints,
        tips: existing.tips,
        combos: Some(combos),
        pending_macros: remaining,
        source: existing.source,
        confidence: existing.confidence,
    };
    match state.profile_store.upsert_binding(req) {
        Ok(binding) => {
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            (
                StatusCode::OK,
                Json(json!({ "binding": binding, "active": state.active_resolved() })),
            )
        }
        Err(msg) => (StatusCode::BAD_REQUEST, Json(json!({ "detail": msg }))),
    }
}

#[derive(Deserialize)]
struct ContextReq {
    mode: ControlContext,
}

async fn set_context(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ContextReq>,
) -> impl IntoResponse {
    state.set_context_mode(body.mode);
    state.resolve_and_apply(None);
    state.notify_state_change(true).await;
    Json(json!({ "contextMode": body.mode, "active": state.active_resolved() }))
}

#[derive(Deserialize)]
struct WatcherReq {
    enabled: bool,
}

async fn toggle_watcher(
    State(state): State<Arc<AppState>>,
    Json(body): Json<WatcherReq>,
) -> impl IntoResponse {
    state.prompt_watcher.set_enabled(body.enabled);
    if !body.enabled {
        state
            .hub
            .broadcast_clients(&json!({ "type": "prompt_pulse", "prompts": [] }))
            .await;
    }
    state.notify_state_change(false).await;
    Json(json!({ "watcherEnabled": state.prompt_watcher.is_enabled() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LookupReq {
    process_name: String,
    #[serde(default)]
    window_title: String,
}

async fn trigger_lookup(
    State(state): State<Arc<AppState>>,
    Json(body): Json<LookupReq>,
) -> impl IntoResponse {
    let entry = state
        .lookup_cache
        .lookup_game(&body.process_name, &body.window_title, true)
        .await;
    let found = entry.as_ref().map(|e| e.found).unwrap_or(false);
    state.resolve_and_apply(None);
    state.notify_state_change(true).await;
    Json(json!({ "found": found, "entry": entry, "active": state.active_resolved() }))
}
