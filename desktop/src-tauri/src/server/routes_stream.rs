use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::stream::unfold;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::input_bridge::{
    click_mouse, mouse_button_down, mouse_button_up, move_mouse, scroll_horizontal, scroll_mouse,
    trigger_hotkey, zoom_mouse,
};
use crate::server::state::AppState;
use crate::streaming::mjpeg::spawn_mjpeg_stream;
use crate::streaming::stream_mgr::StreamPacket;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/stream/status", get(get_stream_status))
        .route("/api/stream/config", post(update_stream_config))
        .route("/api/stream/mjpeg", get(stream_mjpeg))
        .route("/api/audio/status", get(get_audio_status))
        .route("/api/kbm/hotkey", post(fire_kbm_hotkey))
        .route("/ws/stream", get(ws_stream))
        .route("/ws/audio", get(ws_audio))
        .route("/ws/input", get(ws_input))
}

async fn get_stream_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.stream_manager.status().await)
}

#[derive(Deserialize)]
struct KbmHotkeyReq {
    key: String,
}

async fn fire_kbm_hotkey(Json(body): Json<KbmHotkeyReq>) -> impl IntoResponse {
    trigger_hotkey(&body.key);
    Json(json!({ "ok": true }))
}

async fn get_audio_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.audio_manager.status())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StreamConfigReq {
    preset: Option<String>,
    width: Option<u32>,
    fps: Option<u32>,
    bitrate_kbps: Option<u32>,
}

async fn update_stream_config(
    State(state): State<Arc<AppState>>,
    Json(body): Json<StreamConfigReq>,
) -> impl IntoResponse {
    let (w, f, b) = match body.preset.as_deref() {
        Some("720p30") => (1280, 30, 3500),
        Some("720p60") => (1280, 60, 5500),
        Some("1080p30") => (1920, 30, 6000),
        Some("1080p60") => (1920, 60, 9000),
        _ => (
            body.width.unwrap_or(state.settings.stream_width).clamp(640, 1920),
            body.fps.unwrap_or(state.settings.stream_fps).clamp(15, 60),
            body.bitrate_kbps
                .unwrap_or(state.settings.stream_bitrate_kbps)
                .clamp(800, 16000),
        ),
    };
    let status = state.stream_manager.update_config(w, f, b).await;
    state.notify_state_change(false).await;
    Json(json!({ "stream": status }))
}

async fn stream_mjpeg(State(state): State<Arc<AppState>>) -> Response {
    let Some(rx) = spawn_mjpeg_stream(&state.settings) else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Streaming disabled or FFmpeg missing.")
            .into_response();
    };
    state.stream_manager.track_mjpeg_viewer(1);
    state.notify_state_change(false).await;

    let stream = unfold((rx, Arc::clone(&state)), |(mut rx, st)| async move {
        match rx.recv().await {
            Some(bytes) => Some((Ok::<Vec<u8>, Infallible>(bytes), (rx, st))),
            None => {
                st.stream_manager.track_mjpeg_viewer(-1);
                st.notify_state_change(false).await;
                None
            }
        }
    });

    let mut resp = Response::new(Body::from_stream(stream));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("multipart/x-mixed-replace; boundary=tetherframe"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    resp
}

async fn ws_stream(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_stream_ws(socket, state))
}

async fn handle_stream_ws(mut socket: WebSocket, state: Arc<AppState>) {
    let viewer_id = Uuid::new_v4().simple().to_string()[..10].to_string();
    let mut rx = match state.stream_manager.subscribe(viewer_id.clone()).await {
        Ok(rx) => rx,
        Err(msg) => {
            let _ = socket
                .send(Message::Text(json!({ "type": "stream_error", "message": msg }).to_string().into()))
                .await;
            return;
        }
    };
    state.notify_state_change(false).await;

    loop {
        tokio::select! {
            pkt = rx.recv() => {
                match pkt {
                    Some(StreamPacket::Json(v)) => {
                        if socket.send(Message::Text(v.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(StreamPacket::Binary(bytes)) => {
                        if socket.send(Message::Binary(bytes.into())).await.is_err() {
                            break;
                        }
                    }
                    Some(StreamPacket::Close) | None => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
    state.stream_manager.unsubscribe(&viewer_id).await;
    state.notify_state_change(false).await;
}

async fn ws_audio(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_audio_ws(socket, state))
}

async fn handle_audio_ws(mut socket: WebSocket, state: Arc<AppState>) {
    let viewer_id = Uuid::new_v4().simple().to_string()[..10].to_string();
    let mut rx = match state.audio_manager.subscribe(viewer_id.clone()) {
        Ok(rx) => rx,
        Err(msg) => {
            let _ = socket
                .send(Message::Text(json!({ "type": "audio_error", "message": msg }).to_string().into()))
                .await;
            return;
        }
    };
    let _ = socket
        .send(Message::Text(
            json!({ "type": "audio_init", "sampleRate": 24000, "channels": 2 })
                .to_string()
                .into(),
        ))
        .await;
    state.notify_state_change(false).await;

    loop {
        tokio::select! {
            chunk = rx.recv() => {
                match chunk {
                    Some(bytes) => {
                        if socket.send(Message::Binary(bytes.into())).await.is_err() {
                            break;
                        }
                    }
                    None => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
    state.audio_manager.unsubscribe(&viewer_id);
    state.notify_state_change(false).await;
}

async fn ws_input(
    ws: WebSocketUpgrade,
    Query(params): Query<HashMap<String, String>>,
    State(state): State<Arc<AppState>>,
) -> Response {
    if !state.verify_pin(params.get("pin").map(String::as_str)) {
        return (StatusCode::FORBIDDEN, "PIN required").into_response();
    }
    ws.on_upgrade(handle_input_ws)
}

async fn handle_input_ws(mut socket: WebSocket) {
    let mut left_held = false;
    let mut right_held = false;
    let mut middle_held = false;

    while let Some(Ok(Message::Text(text))) = socket.recv().await {
        let Ok(v) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        match v.get("type").and_then(Value::as_str) {
            Some("move") => {
                let dx = v.get("dx").and_then(Value::as_i64).unwrap_or(0) as i32;
                let dy = v.get("dy").and_then(Value::as_i64).unwrap_or(0) as i32;
                move_mouse(dx, dy);
            }
            Some("down") => {
                let btn = v.get("button").and_then(Value::as_str).unwrap_or("left");
                match btn {
                    "right" => right_held = true,
                    "middle" => middle_held = true,
                    _ => left_held = true,
                }
                mouse_button_down(btn);
            }
            Some("up") => {
                let btn = v.get("button").and_then(Value::as_str).unwrap_or("left");
                match btn {
                    "right" => right_held = false,
                    "middle" => middle_held = false,
                    _ => left_held = false,
                }
                mouse_button_up(btn);
            }
            Some("click") => {
                click_mouse(v.get("button").and_then(Value::as_str).unwrap_or("left"));
            }
            Some("scroll") => {
                let delta = v.get("delta").and_then(Value::as_i64).unwrap_or(0) as i32;
                let hdelta = v.get("deltaX").and_then(Value::as_i64).unwrap_or(0) as i32;
                if delta != 0 {
                    scroll_mouse(delta);
                }
                if hdelta != 0 {
                    scroll_horizontal(hdelta);
                }
            }
            Some("zoom") => {
                let delta = v.get("delta").and_then(Value::as_i64).unwrap_or(0) as i32;
                if delta != 0 {
                    zoom_mouse(delta);
                }
            }
            Some("hotkey") => {
                if let Some(key) = v.get("key").and_then(Value::as_str) {
                    trigger_hotkey(key);
                }
            }
            _ => {}
        }
    }

    // Release any button still held when the socket drops so Windows never sticks.
    if left_held {
        mouse_button_up("left");
    }
    if right_held {
        mouse_button_up("right");
    }
    if middle_held {
        mouse_button_up("middle");
    }
}
