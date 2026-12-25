use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::domain::ControllerType;
use crate::server::state::AppState;
use crate::setup_checks::{launch_interception_installer, launch_interception_uninstaller};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AssignRequest {
    device_id: String,
    slot: Option<u8>,
    controller_type: Option<ControllerType>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnassignRequest {
    device_id: String,
}

async fn get_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.kbd_splitter.status())
}

async fn arm_identify(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    state.kbd_splitter.arm_identify();
    Json(state.kbd_splitter.status())
}

async fn assign(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AssignRequest>,
) -> impl IntoResponse {
    let slot = body.slot.unwrap_or(2).clamp(1, state.settings.max_players as u8);
    let ctype = body.controller_type.unwrap_or(ControllerType::Xbox360);
    match state.kbd_splitter.assign_device(&body.device_id, slot, ctype) {
        Ok(assignment) => {
            state.notify_state_change(false).await;
            (StatusCode::OK, Json(json!({ "ok": true, "assignment": assignment }))).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
    }
}

async fn unassign(
    State(state): State<Arc<AppState>>,
    Json(body): Json<UnassignRequest>,
) -> impl IntoResponse {
    state.kbd_splitter.unassign_device(&body.device_id);
    state.notify_state_change(false).await;
    Json(state.kbd_splitter.status())
}

async fn unlock_all(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    state.kbd_splitter.unlock_all();
    state.notify_state_change(false).await;
    Json(state.kbd_splitter.status())
}

async fn install_interception() -> impl IntoResponse {
    match launch_interception_installer() {
        Ok(msg) => (StatusCode::OK, Json(json!({ "ok": true, "message": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "message": err })),
        ),
    }
}

async fn uninstall_interception() -> impl IntoResponse {
    match launch_interception_uninstaller() {
        Ok(msg) => (StatusCode::OK, Json(json!({ "ok": true, "message": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "message": err })),
        ),
    }
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/keyboard-splitter/status", get(get_status))
        .route("/api/keyboard-splitter/identify", post(arm_identify))
        .route("/api/keyboard-splitter/assign", post(assign))
        .route("/api/keyboard-splitter/unassign", post(unassign))
        .route("/api/keyboard-splitter/unlock-all", post(unlock_all))
        .route(
            "/api/keyboard-splitter/install-interception",
            post(install_interception),
        )
        .route(
            "/api/keyboard-splitter/uninstall-interception",
            post(uninstall_interception),
        )
}
