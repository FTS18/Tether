use std::sync::Arc;

use serde_json::{json, Value};

use crate::domain::{ControlContext, ControllerType, CreateBindingRequest};
use crate::server::state::AppState;

/// Executes an authenticated remote dashboard command from /host/.
pub async fn handle_admin_command(state: &Arc<AppState>, action: &str, params: &Value) -> Result<Value, String> {
    match action {
        "set_active_profile" => {
            let auto_mode = params.get("autoMode").and_then(Value::as_bool).unwrap_or(true);
            let profile_id = params.get("profileId").and_then(Value::as_str).map(String::from);
            let controller_type = params
                .get("controllerType")
                .and_then(|v| serde_json::from_value::<ControllerType>(v.clone()).ok());
            if !auto_mode && profile_id.is_none() {
                return Err("profileId required.".into());
            }
            state.set_active_override(auto_mode, profile_id, controller_type);
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            Ok(json!({ "active": state.active_resolved() }))
        }
        "create_binding" => {
            let req: CreateBindingRequest =
                serde_json::from_value(params.clone()).map_err(|e| format!("Invalid binding: {e}"))?;
            let binding = state.profile_store.upsert_binding(req)?;
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            Ok(json!({ "binding": binding }))
        }
        "delete_binding" => {
            let id = params
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| "id required.".to_string())?;
            if !state.profile_store.delete_binding(id) {
                return Err("Binding not found.".into());
            }
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            Ok(json!({ "deleted": true, "id": id }))
        }
        "update_slot" => {
            let slot = params
                .get("slot")
                .and_then(Value::as_u64)
                .ok_or_else(|| "slot required.".to_string())? as u8;
            let profile_id = params.get("profileId").and_then(Value::as_str);
            if let Some(pid) = profile_id {
                state.profile_store.get_profile(pid)?;
            }
            let controller_type = params
                .get("controllerType")
                .and_then(|v| serde_json::from_value::<ControllerType>(v.clone()).ok());
            let follow_auto = params.get("followAuto").and_then(Value::as_bool);
            let color = params.get("color").and_then(Value::as_str);
            let updated = state
                .slot_manager
                .configure_slot(slot, profile_id, controller_type, follow_auto, color)?;
            state.notify_state_change(true).await;
            Ok(json!({ "slot": updated }))
        }
        "swap_slots" => {
            let a = params.get("slotA").and_then(Value::as_u64).unwrap_or(1) as u8;
            let b = params.get("slotB").and_then(Value::as_u64).unwrap_or(2) as u8;
            let slots = state.slot_manager.swap_slots(a, b)?;
            state.notify_state_change(true).await;
            Ok(json!({ "slots": slots }))
        }
        "release_slot" => {
            let slot = params
                .get("slot")
                .and_then(Value::as_u64)
                .ok_or_else(|| "slot required.".to_string())? as u8;
            let updated = state.slot_manager.release_slot(slot)?;
            state.notify_state_change(true).await;
            Ok(json!({ "slot": updated }))
        }
        "reserve_p1" => {
            let enabled = params.get("enabled").and_then(Value::as_bool).unwrap_or(false);
            let slots = state.slot_manager.set_reserve_p1(enabled)?;
            state.notify_state_change(true).await;
            Ok(json!({ "reserved": enabled, "slots": slots }))
        }
        "set_pin" => {
            let pin = params.get("pin").and_then(Value::as_str).unwrap_or("");
            state.set_join_pin(pin);
            let enabled = !pin.trim().is_empty();
            state.notify_state_change(false).await;
            Ok(json!({ "pinEnabled": enabled }))
        }
        "set_stream_quality" => {
            let (w, f, b) = match params.get("preset").and_then(Value::as_str) {
                Some("720p30") => (1280, 30, 3500),
                Some("720p60") => (1280, 60, 5500),
                Some("1080p30") => (1920, 30, 6000),
                Some("1080p60") => (1920, 60, 9000),
                _ => (
                    state.settings.stream_width,
                    state.settings.stream_fps,
                    state.settings.stream_bitrate_kbps,
                ),
            };
            let status = state.stream_manager.update_config(w, f, b).await;
            state.notify_state_change(false).await;
            Ok(json!({ "stream": status }))
        }
        "set_context" => {
            let mode = match params.get("mode").and_then(Value::as_str) {
                Some("menu") => ControlContext::Menu,
                _ => ControlContext::Gameplay,
            };
            state.set_context_mode(mode);
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            Ok(json!({ "contextMode": mode, "active": state.active_resolved() }))
        }
        "lookup_online" => {
            let process_name = params.get("processName").and_then(Value::as_str).unwrap_or("");
            let window_title = params.get("windowTitle").and_then(Value::as_str).unwrap_or("");
            let found = state
                .lookup_cache
                .lookup_game(process_name, window_title, true)
                .await
                .map(|e| e.found)
                .unwrap_or(false);
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            Ok(json!({ "found": found, "active": state.active_resolved() }))
        }
        _ => Err(format!("Unknown admin action: {action}")),
    }
}
