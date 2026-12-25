use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tracing::{info, warn};

use crate::domain::ClientMessage;
use crate::input_bridge::{
    click_mouse, mouse_button_down, mouse_button_up, move_mouse, scroll_horizontal, scroll_mouse,
    trigger_hotkey, zoom_mouse,
};
use crate::remote_admin::handle_admin_command;
use crate::server::state::AppState;
use crate::streaming::mjpeg::spawn_raw_jpeg_stream;
use crate::webrtc_peer::WebRtcPeerManager;

const JPEG_HEADER_BYTE: u8 = 0x01;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub enabled: bool,
    pub connected: bool,
    pub signaling_url: String,
    pub room_code: String,
    pub play_url: String,
    pub host_url: String,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredRoom {
    signaling_url: String,
    room_code: String,
    host_token: String,
    join_token: String,
    admin_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterResponse {
    room_code: String,
    host_token: String,
    join_token: Option<String>,
    admin_token: Option<String>,
}

fn load_stored_room(data_dir: &Path, signaling_url: &str) -> Option<StoredRoom> {
    let path = data_dir.join("remote_room.json");
    let raw = fs::read_to_string(path).ok()?;
    let room: StoredRoom = serde_json::from_str(&raw).ok()?;
    if room.signaling_url == signaling_url && !room.room_code.is_empty() && !room.host_token.is_empty()
    {
        Some(room)
    } else {
        None
    }
}

fn save_stored_room(data_dir: &Path, room: &StoredRoom) {
    let _ = fs::create_dir_all(data_dir);
    let path = data_dir.join("remote_room.json");
    if let Ok(text) = serde_json::to_string_pretty(room) {
        let _ = fs::write(path, text);
    }
}

fn make_urls(site_url: &str, room: &StoredRoom) -> (String, String) {
    // Fragment hash keeps room tokens out of HTTP server logs and Referer headers.
    let play = format!(
        "{}/play/#room={}&t={}",
        site_url, room.room_code, room.join_token
    );
    let host = format!(
        "{}/host/#room={}&admin={}",
        site_url, room.room_code, room.admin_token
    );
    (play, host)
}

fn apply_trackpad_value(v: &Value, held: &mut (bool, bool, bool)) {
    match v.get("action").and_then(Value::as_str).or_else(|| v.get("type").and_then(Value::as_str)) {
        Some("move") => {
            let dx = v.get("dx").and_then(Value::as_i64).unwrap_or(0) as i32;
            let dy = v.get("dy").and_then(Value::as_i64).unwrap_or(0) as i32;
            move_mouse(dx, dy);
        }
        Some("down") => {
            let btn = v.get("button").and_then(Value::as_str).unwrap_or("left");
            match btn {
                "right" => held.1 = true,
                "middle" => held.2 = true,
                _ => held.0 = true,
            }
            mouse_button_down(btn);
        }
        Some("up") => {
            let btn = v.get("button").and_then(Value::as_str).unwrap_or("left");
            match btn {
                "right" => held.1 = false,
                "middle" => held.2 = false,
                _ => held.0 = false,
            }
            mouse_button_up(btn);
        }
        Some("click") => click_mouse(v.get("button").and_then(Value::as_str).unwrap_or("left")),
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

fn release_held_mouse(held: &mut (bool, bool, bool)) {
    if held.0 {
        mouse_button_up("left");
        held.0 = false;
    }
    if held.1 {
        mouse_button_up("right");
        held.1 = false;
    }
    if held.2 {
        mouse_button_up("middle");
        held.2 = false;
    }
}

async fn ensure_room_registered(state: &AppState) -> Result<StoredRoom, String> {
    let existing = load_stored_room(&state.settings.data_dir, &state.settings.signaling_url);
    let host_name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Tether PC".into());
    let endpoint = format!("{}/api/rooms", state.settings.signaling_url);

    let payload = if let Some(ref ex) = existing {
        json!({
            "roomCode": ex.room_code,
            "hostName": host_name,
            "hostToken": ex.host_token,
            "joinToken": ex.join_token,
            "adminToken": ex.admin_token,
        })
    } else {
        json!({ "hostName": host_name })
    };

    let resp = state
        .http_client
        .post(&endpoint)
        .json(&payload)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| format!("Signaling register failed: {e}"))?;

    let status = resp.status();
    if status.as_u16() == 403 || status.as_u16() == 409 {
        // Stale local room record (e.g. reused code); allocate a fresh room.
        let fresh_resp = state
            .http_client
            .post(&endpoint)
            .json(&json!({ "hostName": host_name }))
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|e| format!("Fresh room register failed: {e}"))?;
        if !fresh_resp.status().is_success() {
            return Err(format!("Fresh room HTTP {}", fresh_resp.status()));
        }
        let reg: RegisterResponse = fresh_resp
            .json()
            .await
            .map_err(|e| format!("Invalid register JSON: {e}"))?;
        let room = StoredRoom {
            signaling_url: state.settings.signaling_url.clone(),
            room_code: reg.room_code,
            host_token: reg.host_token,
            join_token: reg.join_token.unwrap_or_default(),
            admin_token: reg.admin_token.unwrap_or_default(),
        };
        save_stored_room(&state.settings.data_dir, &room);
        return Ok(room);
    }

    if !status.is_success() {
        return Err(format!("Signaling register HTTP {status}"));
    }
    let reg: RegisterResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid register JSON: {e}"))?;
    let room = StoredRoom {
        signaling_url: state.settings.signaling_url.clone(),
        room_code: reg.room_code,
        host_token: reg.host_token,
        join_token: reg
            .join_token
            .or_else(|| existing.as_ref().map(|e| e.join_token.clone()))
            .unwrap_or_default(),
        admin_token: reg
            .admin_token
            .or_else(|| existing.as_ref().map(|e| e.admin_token.clone()))
            .unwrap_or_default(),
    };
    save_stored_room(&state.settings.data_dir, &room);
    Ok(room)
}

fn send_to_peer(out_tx: &mpsc::UnboundedSender<WsMessage>, peer_id: &str, mut body: Value) {
    if let Some(obj) = body.as_object_mut() {
        obj.insert("to".to_string(), json!(peer_id));
    }
    let _ = out_tx.send(WsMessage::Text(body.to_string().into()));
}

async fn handle_player_payload(
    state: &Arc<AppState>,
    out_tx: &mpsc::UnboundedSender<WsMessage>,
    peer_id: &str,
    peer_clients: &mut HashMap<String, (u8, String)>,
    payload: Value,
) {
    let parsed = match serde_json::from_value::<ClientMessage>(payload) {
        Ok(m) => m,
        Err(e) => {
            send_to_peer(
                out_tx,
                peer_id,
                json!({ "type": "error", "code": "invalid_payload", "message": e.to_string() }),
            );
            return;
        }
    };

    match parsed {
        ClientMessage::Join {
            client_id: cid,
            label,
            preferred_slot,
            controller_type,
            profile_id,
            pin,
        } => {
            if !state.verify_pin(pin.as_deref()) {
                send_to_peer(
                    out_tx,
                    peer_id,
                    json!({ "type": "error", "code": "pin_required", "message": "Enter the room PIN shown on Host Dashboard." }),
                );
                return;
            }
            let active = state.active_resolved();
            let follow_auto = profile_id.is_none();
            let chosen_profile = match &profile_id {
                Some(pid) => match state.profile_store.get_profile(pid) {
                    Ok(p) => p,
                    Err(e) => {
                        send_to_peer(
                            out_tx,
                            peer_id,
                            json!({ "type": "error", "code": "profile_not_found", "message": e }),
                        );
                        return;
                    }
                },
                None => active.profile.clone(),
            };
            let chosen_type = controller_type.unwrap_or(if follow_auto {
                active.controller_type
            } else {
                chosen_profile.controller_type
            });
            let slot = match state.slot_manager.claim_slot(
                &cid,
                &label,
                &chosen_profile.id,
                chosen_type,
                preferred_slot,
                follow_auto,
            ) {
                Ok(s) => s,
                Err(e) => {
                    send_to_peer(
                        out_tx,
                        peer_id,
                        json!({ "type": "error", "code": "slot_unavailable", "message": e }),
                    );
                    return;
                }
            };

            let (tx, mut rx) = mpsc::unbounded_channel::<String>();
            let out_fwd = out_tx.clone();
            let target = peer_id.to_string();
            tokio::spawn(async move {
                while let Some(raw) = rx.recv().await {
                    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                        send_to_peer(&out_fwd, &target, val);
                    }
                }
            });
            let _ = state
                .hub
                .register_client(cid.clone(), format!("remote-{peer_id}"), tx)
                .await;
            peer_clients.insert(peer_id.to_string(), (slot.slot, cid.clone()));

            let prof = state
                .profile_store
                .get_profile(&slot.profile_id)
                .unwrap_or(chosen_profile);
            let use_active = slot.profile_id == active.profile.id;
            send_to_peer(
                out_tx,
                peer_id,
                json!({
                    "type": "joined",
                    "buildId": state.current_build_id(),
                    "slot": slot.slot,
                    "color": slot.color,
                    "clientId": cid,
                    "controllerType": slot.controller_type,
                    "driverKind": slot.driver_kind,
                    "profile": prof,
                    "buttonHints": if use_active { &active.button_hints } else { &prof.button_hints },
                    "tips": if use_active { &active.tips } else { &prof.tips },
                    "combos": if use_active { &active.combos } else { &prof.combos },
                    "activeGame": { "processName": active.process_name, "windowTitle": active.window_title },
                    "autoMeta": state.build_auto_meta(use_active),
                    "followAuto": follow_auto,
                }),
            );
            state.notify_state_change(false).await;
        }
        ClientMessage::Ping { ts } => {
            if let Some((sn, cid)) = peer_clients.get(peer_id) {
                state.slot_manager.touch(*sn, cid);
                send_to_peer(out_tx, peer_id, json!({ "type": "pong", "ts": ts }));
            }
        }
        ClientMessage::Input { seq, state: snap } => {
            let Some((_, cid)) = peer_clients.get(peer_id) else {
                return;
            };
            let Some(cur_slot) = state.slot_manager.get_slot_for_client(cid) else {
                send_to_peer(
                    out_tx,
                    peer_id,
                    json!({ "type": "error", "code": "slot_released", "message": "Slot was released by host." }),
                );
                peer_clients.remove(peer_id);
                return;
            };
            state.slot_manager.apply_input(cur_slot, cid, seq, &snap);
        }
        ClientMessage::SetPreferences {
            controller_type,
            profile_id,
            follow_auto,
        } => {
            let Some((sn, _)) = peer_clients.get(peer_id) else {
                return;
            };
            if let Ok(updated) = state.slot_manager.configure_slot(
                *sn,
                profile_id.as_deref(),
                controller_type,
                follow_auto,
                None,
            ) {
                let active = state.active_resolved();
                let prof = state
                    .profile_store
                    .get_profile(&updated.profile_id)
                    .unwrap_or_else(|_| active.profile.clone());
                let use_active = updated.profile_id == active.profile.id;
                send_to_peer(
                    out_tx,
                    peer_id,
                    json!({
                        "type": "profile_sync",
                        "buildId": state.current_build_id(),
                        "slot": updated.slot,
                        "color": updated.color,
                        "controllerType": updated.controller_type,
                        "profile": prof,
                        "buttonHints": if use_active { &active.button_hints } else { &prof.button_hints },
                        "tips": if use_active { &active.tips } else { &prof.tips },
                        "combos": if use_active { &active.combos } else { &prof.combos },
                        "activeGame": { "processName": active.process_name, "windowTitle": active.window_title },
                        "autoMeta": state.build_auto_meta(use_active),
                    }),
                );
                state.notify_state_change(false).await;
            }
        }
    }
}

pub fn spawn_remote_bridge(
    state: Arc<AppState>,
    mut stop_rx: broadcast::Receiver<()>,
    mut enabled_rx: tokio::sync::watch::Receiver<bool>,
) {
    if state.settings.signaling_url.is_empty() {
        return;
    }

    tokio::spawn(async move {
        let mut backoff = Duration::from_secs(3);
        loop {
            while !*enabled_rx.borrow() {
                state.set_remote_status(RemoteStatus {
                    enabled: false,
                    connected: false,
                    signaling_url: state.settings.signaling_url.clone(),
                    room_code: String::new(),
                    play_url: String::new(),
                    host_url: String::new(),
                    last_error: None,
                });
                tokio::select! {
                    _ = stop_rx.recv() => return,
                    res = enabled_rx.changed() => {
                        if res.is_err() {
                            return;
                        }
                    }
                }
            }

            let room = match ensure_room_registered(&state).await {
                Ok(r) => {
                    let (play_url, host_url) = make_urls(&state.settings.public_site_url, &r);
                    state.set_remote_status(RemoteStatus {
                        enabled: true,
                        connected: false,
                        signaling_url: r.signaling_url.clone(),
                        room_code: r.room_code.clone(),
                        play_url,
                        host_url,
                        last_error: None,
                    });
                    r
                }
                Err(err) => {
                    warn!("Remote relay registration skipped: {err}");
                    state.update_remote_error(false, Some(err));
                    tokio::select! {
                        _ = stop_rx.recv() => break,
                        _ = enabled_rx.changed() => continue,
                        _ = tokio::time::sleep(backoff) => {}
                    }
                    backoff = (backoff * 2).min(Duration::from_secs(30));
                    continue;
                }
            };

            let ws_base = room
                .signaling_url
                .replacen("https://", "wss://", 1)
                .replacen("http://", "ws://", 1);
            let ws_url = format!(
                "{ws_base}/ws?room={}&role=host&token={}&peer=host",
                room.room_code, room.host_token
            );

            match connect_async(&ws_url).await {
                Ok((ws_stream, _)) => {
                    backoff = Duration::from_secs(3);
                    info!("Remote relay connected (room {})", room.room_code);
                    let (play_url, host_url) = make_urls(&state.settings.public_site_url, &room);
                    state.set_remote_status(RemoteStatus {
                        enabled: true,
                        connected: true,
                        signaling_url: room.signaling_url.clone(),
                        room_code: room.room_code.clone(),
                        play_url,
                        host_url,
                        last_error: None,
                    });
                    state.notify_state_change(false).await;

                    let should_stop =
                        run_connected_loop(&state, ws_stream, &mut stop_rx, &mut enabled_rx).await;
                    state.hub.set_remote_host_tx(None).await;
                    state.update_remote_error(false, None);
                    if should_stop {
                        break;
                    }
                }
                Err(err) => {
                    warn!("Remote relay connect failed: {err}");
                    state.update_remote_error(false, Some(err.to_string()));
                }
            }

            tokio::select! {
                _ = stop_rx.recv() => break,
                _ = enabled_rx.changed() => continue,
                _ = tokio::time::sleep(backoff) => {}
            }
            backoff = (backoff * 2).min(Duration::from_secs(30));
        }
    });
}

async fn run_connected_loop(
    state: &Arc<AppState>,
    ws_stream: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    stop_rx: &mut broadcast::Receiver<()>,
    enabled_rx: &mut tokio::sync::watch::Receiver<bool>,
) -> bool {
    let (mut sink, mut stream) = ws_stream.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<WsMessage>();
    let (host_str_tx, mut host_str_rx) = mpsc::unbounded_channel::<String>();
    state.hub.set_remote_host_tx(Some(host_str_tx)).await;

    let fwd_tx = out_tx.clone();
    let host_fwd = tokio::spawn(async move {
        while let Some(s) = host_str_rx.recv().await {
            if fwd_tx.send(WsMessage::Text(s.into())).is_err() {
                break;
            }
        }
    });

    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if sink.send(msg).await.is_err() {
                break;
            }
        }
    });

    let initial = state.build_host_snapshot().await;
    let _ = out_tx.send(WsMessage::Text(initial.to_string().into()));

    let mut peer_clients: HashMap<String, (u8, String)> = HashMap::new();
    let mut webrtc_mgr = WebRtcPeerManager::new();
    let mut held_mouse = (false, false, false);
    let mut stream_task: Option<tokio::task::JoinHandle<()>> = None;
    let mut stop_requested = false;

    loop {
        tokio::select! {
            _ = stop_rx.recv() => {
                stop_requested = true;
                break;
            }
            _ = enabled_rx.changed() => {
                if !*enabled_rx.borrow() {
                    break;
                }
            }
            incoming = stream.next() => {
                let text = match incoming {
                    Some(Ok(WsMessage::Text(t))) => t,
                    Some(Ok(WsMessage::Close(_))) | Some(Err(_)) | None => break,
                    _ => continue,
                };
                let Ok(val) = serde_json::from_str::<Value>(&text) else {
                    continue;
                };
                let msg_type = val.get("type").and_then(Value::as_str).unwrap_or("").to_string();
                let role = val.get("role").and_then(Value::as_str).unwrap_or("").to_string();
                let from = val.get("from").and_then(Value::as_str).unwrap_or("").to_string();

                if msg_type == "stream_demand" {
                    let viewers = val.get("viewers").and_then(Value::as_u64).unwrap_or(0);
                    webrtc_mgr.set_video_all(viewers > 0);
                    if viewers > 0 && stream_task.is_none() {
                        let mut preview_settings = state.settings.clone();
                        preview_settings.stream_width = preview_settings.stream_width.min(960);
                        preview_settings.stream_fps = preview_settings.stream_fps.min(18);
                        if let Some(mut rx) = spawn_raw_jpeg_stream(&preview_settings) {
                            let tx_bin = out_tx.clone();
                            stream_task = Some(tokio::spawn(async move {
                                while let Some(jpeg) = rx.recv().await {
                                    let mut frame = Vec::with_capacity(jpeg.len() + 1);
                                    frame.push(JPEG_HEADER_BYTE);
                                    frame.extend_from_slice(&jpeg);
                                    if tx_bin.send(WsMessage::Binary(frame.into())).is_err() {
                                        break;
                                    }
                                }
                            }));
                        }
                    } else if viewers == 0 {
                        if let Some(task) = stream_task.take() {
                            task.abort();
                        }
                    }
                    continue;
                }

                if msg_type == "peer_left" {
                    webrtc_mgr.remove_peer(&from);
                    release_held_mouse(&mut held_mouse);
                    if let Some((sn, cid)) = peer_clients.remove(&from) {
                        state.hub.unregister_client(&cid, &format!("remote-{from}")).await;
                        state.slot_manager.mark_disconnected(sn, &cid);
                        state.notify_state_change(false).await;
                    }
                    continue;
                }

                if role == "player" && msg_type == "offer" {
                    if let Some(sdp) = val
                        .get("sdp")
                        .and_then(|s| s.get("sdp"))
                        .and_then(Value::as_str)
                    {
                        webrtc_mgr.handle_offer(
                            from.clone(),
                            sdp.to_string(),
                            Arc::clone(state),
                            out_tx.clone(),
                        );
                    }
                    continue;
                }

                if role == "player" && msg_type == "ice" {
                    if let Some(cand) = val
                        .get("candidate")
                        .and_then(|c| c.get("candidate"))
                        .and_then(Value::as_str)
                    {
                        webrtc_mgr.handle_ice(&from, cand);
                    }
                    continue;
                }

                if role == "player" && msg_type == "trackpad" {
                    apply_trackpad_value(&val, &mut held_mouse);
                    continue;
                }

                if role == "admin" && msg_type == "admin_cmd" {
                    let cmd_id = val.get("id").and_then(Value::as_str).unwrap_or("").to_string();
                    let action = val.get("action").and_then(Value::as_str).unwrap_or("");
                    let params = val.get("params").cloned().unwrap_or_else(|| json!({}));
                    match handle_admin_command(state, action, &params).await {
                        Ok(data) => send_to_peer(
                            &out_tx,
                            &from,
                            json!({ "type": "admin_res", "id": cmd_id, "ok": true, "data": data }),
                        ),
                        Err(err) => send_to_peer(
                            &out_tx,
                            &from,
                            json!({ "type": "admin_res", "id": cmd_id, "ok": false, "error": err }),
                        ),
                    }
                    continue;
                }

                if role == "player" && matches!(msg_type.as_str(), "join" | "ping" | "input" | "set_preferences") {
                    handle_player_payload(state, &out_tx, &from, &mut peer_clients, val).await;
                }
            }
        }
    }

    webrtc_mgr.shutdown();
    if let Some(task) = stream_task.take() {
        task.abort();
    }
    release_held_mouse(&mut held_mouse);
    for (peer_id, (sn, cid)) in peer_clients.drain() {
        state.hub.unregister_client(&cid, &format!("remote-{peer_id}")).await;
        state.slot_manager.mark_disconnected(sn, &cid);
    }
    host_fwd.abort();
    writer.abort();
    stop_requested
}
