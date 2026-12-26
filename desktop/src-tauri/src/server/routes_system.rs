use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::json;

use crate::discovery::build_beacon;
use crate::server::state::AppState;
use crate::setup_checks::{
    check_for_updates, launch_ffmpeg_installer, launch_vigembus_installer, run_system_checks,
    trigger_firewall_prompt,
};

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/discovery/hosts", get(get_discovery_host))
        .route("/api/system/checks", get(get_system_checks))
        .route("/api/system/update-check", get(get_update_check))
        .route("/api/system/allow-firewall", post(allow_firewall))
        .route("/api/system/install-vigembus", post(install_vigembus))
        .route("/api/system/install-ffmpeg", post(install_ffmpeg))
}

/// Read-only system routes safe to expose on the unencrypted LAN HTTP port.
pub fn lan_router() -> Router<Arc<AppState>> {
    Router::new().route("/api/discovery/hosts", get(get_discovery_host))
}

async fn get_discovery_host(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let beacon = build_beacon(&state);
    Json(json!({ "hosts": [beacon] }))
}

async fn get_system_checks(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let report = tokio::task::spawn_blocking(move || run_system_checks(&state))
        .await
        .unwrap_or_else(|_| crate::setup_checks::SystemChecksReport {
            version: env!("CARGO_PKG_VERSION").into(),
            privacy_mode: true,
            updater_configured: false,
            update_feed_url: String::new(),
            items: Vec::new(),
        });
    Json(report)
}

async fn get_update_check(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(check_for_updates(&state.settings).await)
}

async fn allow_firewall(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    trigger_firewall_prompt(state.settings.port, state.settings.http_port);
    Json(json!({ "ok": true, "message": "Requested Windows Firewall elevation prompt." }))
}

async fn install_vigembus() -> impl IntoResponse {
    match launch_vigembus_installer() {
        Ok(msg) => (StatusCode::OK, Json(json!({ "ok": true, "message": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "message": err })),
        ),
    }
}

async fn install_ffmpeg() -> impl IntoResponse {
    match launch_ffmpeg_installer() {
        Ok(msg) => (StatusCode::OK, Json(json!({ "ok": true, "message": msg }))),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "message": err })),
        ),
    }
}
