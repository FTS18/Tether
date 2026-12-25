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
        .route("/api/remote/toggle", post(toggle_remote_relay))
        .route("/api/webrtc/config", get(get_webrtc_config))
}

#[derive(serde::Deserialize)]
struct RemoteToggleReq {
    enabled: bool,
}

async fn toggle_remote_relay(
    State(state): State<Arc<AppState>>,
    Json(body): Json<RemoteToggleReq>,
) -> impl IntoResponse {
    state.set_remote_enabled(body.enabled);
    state.notify_state_change(false).await;
    Json(json!({ "enabled": body.enabled, "remote": state.remote_status() }))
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
    trigger_firewall_prompt(state.settings.port);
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

async fn get_webrtc_config(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let signaling_url = std::env::var("TETHER_SIGNALING_URL").unwrap_or_default();
    let stun_url = std::env::var("TETHER_STUN_URL")
        .unwrap_or_else(|_| "stun:stun.l.google.com:19302".to_string());
    let turn_url = std::env::var("TETHER_TURN_URL").unwrap_or_default();
    let turn_user = std::env::var("TETHER_TURN_USERNAME").unwrap_or_default();
    let turn_cred = std::env::var("TETHER_TURN_CREDENTIAL").unwrap_or_default();

    let mut ice_servers = vec![json!({ "urls": [stun_url] })];
    if !turn_url.is_empty() {
        ice_servers.push(json!({
            "urls": [turn_url],
            "username": turn_user,
            "credential": turn_cred,
        }));
    }

    Json(json!({
        "signalingUrl": signaling_url,
        "roomCode": state.room_code(),
        "pairDeepLink": format!(
            "tether://pair?host={}&port={}&scheme=https",
            state.primary_lan_ip(),
            state.settings.port
        ),
        "iceServers": ice_servers,
        "wanEnabled": !signaling_url.is_empty(),
    }))
}
