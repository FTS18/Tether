use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use serde_json::json;
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::domain::ClientMessage;
use crate::server::state::AppState;

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/ws/host", get(ws_host))
        .route("/ws/controller", get(ws_controller))
}

async fn ws_host(ws: WebSocketUpgrade, State(state): State<Arc<AppState>>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_host_ws(socket, state))
}

async fn handle_host_ws(mut socket: WebSocket, state: Arc<AppState>) {
    let conn_id = Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    state.hub.register_host(conn_id.clone(), tx).await;
    let initial = state.build_host_snapshot().await;
    let _ = socket.send(Message::Text(initial.to_string().into())).await;

    loop {
        tokio::select! {
            out = rx.recv() => {
                match out {
                    Some(msg) => {
                        if socket.send(Message::Text(msg.into())).await.is_err() {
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
    state.hub.unregister_host(&conn_id).await;
}

async fn ws_controller(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_controller_ws(socket, state))
}

async fn send_err(tx: &mpsc::UnboundedSender<String>, code: &str, msg: &str) {
    let _ = tx.send(json!({ "type": "error", "code": code, "message": msg }).to_string());
}

async fn handle_controller_ws(mut socket: WebSocket, state: Arc<AppState>) {
    let conn_id = Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let mut slot_num: Option<u8> = None;
    let mut client_id: Option<String> = None;

    loop {
        tokio::select! {
            out = rx.recv() => {
                match out {
                    Some(msg) => {
                        if socket.send(Message::Text(msg.into())).await.is_err() {
                            break;
                        }
                    }
                    None => break,
                }
            }
            incoming = socket.recv() => {
                let text = match incoming {
                    Some(Ok(Message::Text(t))) => t,
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => continue,
                };
                let parsed = match serde_json::from_str::<ClientMessage>(&text) {
                    Ok(m) => m,
                    Err(e) => {
                        send_err(&tx, "invalid_payload", &e.to_string()).await;
                        continue;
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
                            send_err(&tx, "pin_required", "Enter the room PIN shown on Host Dashboard.").await;
                            continue;
                        }
                        let active = state.active_resolved();
                        let follow_auto = profile_id.is_none();
                        let chosen_profile = match &profile_id {
                            Some(pid) => match state.profile_store.get_profile(pid) {
                                Ok(p) => p,
                                Err(e) => {
                                    send_err(&tx, "profile_not_found", &e).await;
                                    continue;
                                }
                            },
                            None => active.profile.clone(),
                        };
                        let chosen_type = controller_type.unwrap_or(if follow_auto {
                            active.controller_type
                        } else {
                            chosen_profile.controller_type
                        });
                        let slot = match state.slot_manager.claim_slot_with_conn(
                            &cid,
                            Some(&conn_id),
                            &label,
                            &chosen_profile.id,
                            chosen_type,
                            preferred_slot,
                            follow_auto,
                        ) {
                            Ok(s) => s,
                            Err(e) => {
                                send_err(&tx, "slot_unavailable", &e).await;
                                continue;
                            }
                        };
                        let _ = state.hub.register_client(cid.clone(), conn_id.clone(), tx.clone()).await;
                        let prof = state.profile_store.get_profile(&slot.profile_id).unwrap_or(chosen_profile);
                        let use_active = slot.profile_id == active.profile.id;
                        let joined = json!({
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
                            "activeGame": {
                                "processName": active.process_name,
                                "windowTitle": active.window_title,
                            },
                            "autoMeta": state.build_auto_meta(use_active),
                            "followAuto": follow_auto,
                        });
                        let _ = tx.send(joined.to_string());
                        slot_num = Some(slot.slot);
                        client_id = Some(cid);
                        state.notify_state_change(false).await;
                    }
                    ClientMessage::Ping { ts } => {
                        if let (Some(sn), Some(cid)) = (slot_num, client_id.as_deref()) {
                            state.slot_manager.touch(sn, cid);
                            let _ = tx.send(json!({ "type": "pong", "ts": ts }).to_string());
                        } else {
                            send_err(&tx, "not_joined", "Send a join message first.").await;
                        }
                    }
                    ClientMessage::Input { seq, state: snap } => {
                        let Some(cid) = client_id.as_deref() else {
                            send_err(&tx, "not_joined", "Send a join message first.").await;
                            continue;
                        };
                        let Some(cur_slot) = state.slot_manager.get_slot_for_client(cid) else {
                            send_err(&tx, "slot_released", "Slot was released by host.").await;
                            break;
                        };
                        slot_num = Some(cur_slot);
                        state.slot_manager.apply_input(cur_slot, cid, seq, &snap);
                    }
                    ClientMessage::SetPreferences { controller_type, profile_id, follow_auto } => {
                        let Some(sn) = slot_num else {
                            send_err(&tx, "not_joined", "Send a join message first.").await;
                            continue;
                        };
                        if let Some(pid) = &profile_id {
                            if let Err(e) = state.profile_store.get_profile(pid) {
                                send_err(&tx, "profile_not_found", &e).await;
                                continue;
                            }
                        }
                        match state.slot_manager.configure_slot(
                            sn,
                            profile_id.as_deref(),
                            controller_type,
                            follow_auto,
                            None,
                        ) {
                            Ok(updated) => {
                                let active = state.active_resolved();
                                let prof = state
                                    .profile_store
                                    .get_profile(&updated.profile_id)
                                    .unwrap_or_else(|_| active.profile.clone());
                                let use_active = updated.profile_id == active.profile.id;
                                let sync = json!({
                                    "type": "profile_sync",
                                    "buildId": state.current_build_id(),
                                    "slot": updated.slot,
                                    "color": updated.color,
                                    "controllerType": updated.controller_type,
                                    "profile": prof,
                                    "buttonHints": if use_active { &active.button_hints } else { &prof.button_hints },
                                    "tips": if use_active { &active.tips } else { &prof.tips },
                                    "combos": if use_active { &active.combos } else { &prof.combos },
                                    "activeGame": {
                                        "processName": active.process_name,
                                        "windowTitle": active.window_title,
                                    },
                                    "autoMeta": state.build_auto_meta(use_active),
                                });
                                let _ = tx.send(sync.to_string());
                                state.notify_state_change(false).await;
                            }
                            Err(e) => send_err(&tx, "invalid_slot", &e).await,
                        }
                    }
                }
            }
        }
    }

    if let (Some(sn), Some(cid)) = (slot_num, client_id) {
        state.hub.unregister_client(&cid, &conn_id).await;
        let target = state.slot_manager.get_slot_for_client(&cid).unwrap_or(sn);
        if state
            .slot_manager
            .mark_disconnected_if_conn(target, &cid, Some(&conn_id))
        {
            state.notify_state_change(false).await;
        }
    }
}
