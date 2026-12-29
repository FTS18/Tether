use std::sync::Arc;

use axum::extract::{Path as AxumPath, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::domain::{ControllerType, CreateBindingRequest, SlotStatus};
use crate::server::state::AppState;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/health", get(get_health))
        .route("/api/host/state", get(get_host_state))
        .route("/api/profiles", get(list_profiles))
        .route("/api/profiles/active", post(set_active_profile))
        .route("/api/bindings", post(create_binding))
        .route("/api/bindings/{binding_id}", delete(delete_binding))
        .route("/api/slots", get(list_slots))
        .route("/api/slots/{slot}", patch(update_slot).delete(release_slot))
        .route("/api/slots/swap", post(swap_slots))
        .route("/api/slots/reserve-p1", post(reserve_p1))
        .route("/api/security/pin", post(configure_pin))
}

async fn get_health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let connected = state
        .slot_manager
        .snapshots()
        .into_iter()
        .filter(|s| s.status == SlotStatus::Connected)
        .count();
    Json(json!({
        "status": "ok",
        "buildId": state.current_build_id(),
        "driver": state.driver_factory.status(),
        "maxPlayers": state.settings.max_players,
        "connectedSlots": connected,
    }))
}

async fn get_host_state(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.build_host_snapshot().await)
}

async fn list_profiles(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "profiles": state.profile_store.list_profiles(),
        "bindings": state.profile_store.list_bindings(),
        "active": state.active_resolved(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OverrideActiveReq {
    auto_mode: bool,
    profile_id: Option<String>,
    controller_type: Option<ControllerType>,
}

async fn set_active_profile(
    State(state): State<Arc<AppState>>,
    Json(body): Json<OverrideActiveReq>,
) -> impl IntoResponse {
    if !body.auto_mode && body.profile_id.is_none() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "code": "bad_request", "message": "profileId required." } })),
        );
    }
    state.set_active_override(body.auto_mode, body.profile_id, body.controller_type);
    state.resolve_and_apply(None);
    state.notify_state_change(true).await;
    (StatusCode::OK, Json(json!({ "active": state.active_resolved() })))
}

async fn create_binding(
    State(state): State<Arc<AppState>>,
    Json(body): Json<CreateBindingRequest>,
) -> impl IntoResponse {
    match state.profile_store.upsert_binding(body) {
        Ok(binding) => {
            state.resolve_and_apply(None);
            state.notify_state_change(true).await;
            (StatusCode::CREATED, Json(json!({ "binding": binding })))
        }
        Err(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "code": "invalid_binding", "message": msg } })),
        ),
    }
}

async fn delete_binding(
    State(state): State<Arc<AppState>>,
    AxumPath(binding_id): AxumPath<String>,
) -> impl IntoResponse {
    if !state.profile_store.delete_binding(&binding_id) {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": { "code": "not_found", "message": "Binding not found." } })),
        );
    }
    state.resolve_and_apply(None);
    state.notify_state_change(true).await;
    (
        StatusCode::OK,
        Json(json!({ "deleted": true, "id": binding_id })),
    )
}

async fn list_slots(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({ "slots": state.slot_manager.snapshots() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSlotReq {
    profile_id: Option<String>,
    controller_type: Option<ControllerType>,
    follow_auto: Option<bool>,
    color: Option<String>,
}

async fn update_slot(
    State(state): State<Arc<AppState>>,
    AxumPath(slot): AxumPath<u8>,
    Json(body): Json<UpdateSlotReq>,
) -> impl IntoResponse {
    if let Some(pid) = &body.profile_id {
        if let Err(msg) = state.profile_store.get_profile(pid) {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": { "code": "profile_not_found", "message": msg } })),
            );
        }
    }
    match state.slot_manager.configure_slot(
        slot,
        body.profile_id.as_deref(),
        body.controller_type,
        body.follow_auto,
        body.color.as_deref(),
    ) {
        Ok(updated) => {
            if let Some(ct) = body.controller_type {
                state.kbd_splitter.on_slot_type_changed(slot, ct);
            }
            state.notify_state_change(true).await;
            (StatusCode::OK, Json(json!({ "slot": updated })))
        }
        Err(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "code": "invalid_slot", "message": msg } })),
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SwapSlotsReq {
    slot_a: u8,
    slot_b: u8,
}

async fn swap_slots(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SwapSlotsReq>,
) -> impl IntoResponse {
    match state.slot_manager.swap_slots(body.slot_a, body.slot_b) {
        Ok(slots) => {
            state.kbd_splitter.on_slots_swapped(body.slot_a, body.slot_b);
            state.notify_state_change(true).await;
            (StatusCode::OK, Json(json!({ "slots": slots })))
        }
        Err(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "code": "invalid_slot", "message": msg } })),
        ),
    }
}

async fn release_slot(
    State(state): State<Arc<AppState>>,
    AxumPath(slot): AxumPath<u8>,
) -> impl IntoResponse {
    match state.slot_manager.release_slot(slot) {
        Ok(released) => {
            state.kbd_splitter.on_slot_released(slot);
            state.notify_state_change(false).await;
            (StatusCode::OK, Json(json!({ "slot": released })))
        }
        Err(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "code": "invalid_slot", "message": msg } })),
        ),
    }
}

#[derive(Deserialize)]
struct ReserveP1Req {
    enabled: bool,
}

async fn reserve_p1(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ReserveP1Req>,
) -> impl IntoResponse {
    match state.slot_manager.set_reserve_p1(body.enabled) {
        Ok((slots, moved_pair)) => {
            if let Some((slot_a, slot_b)) = moved_pair {
                state.kbd_splitter.on_slots_swapped(slot_a, slot_b);
            }
            state.notify_state_change(true).await;
            (
                StatusCode::OK,
                Json(json!({ "reserved": body.enabled, "slots": slots })),
            )
        }
        Err(msg) => (
            StatusCode::CONFLICT,
            Json(json!({ "error": { "code": "slot_unavailable", "message": msg } })),
        ),
    }
}

#[derive(Deserialize)]
struct PinReq {
    #[serde(default)]
    pin: String,
}

async fn configure_pin(
    State(state): State<Arc<AppState>>,
    Json(body): Json<PinReq>,
) -> impl IntoResponse {
    state.set_join_pin(&body.pin);
    state.notify_state_change(false).await;
    Json(json!({ "pinEnabled": !body.pin.trim().is_empty() }))
}
