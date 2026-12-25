use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use serde_json::{json, Value};
use tokio::sync::{broadcast, Mutex};

use crate::server::state::AppState;

type RoomMap = HashMap<String, broadcast::Sender<(String, String)>>;

#[derive(Default)]
pub struct SignalingRooms {
    rooms: Mutex<RoomMap>,
}

impl SignalingRooms {
    pub async fn join(&self, room: &str) -> broadcast::Sender<(String, String)> {
        let mut map = self.rooms.lock().await;
        if let Some(tx) = map.get(room) {
            return tx.clone();
        }
        let (tx, _) = broadcast::channel(32);
        map.insert(room.to_string(), tx.clone());
        tx
    }
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new().route("/ws/webrtc", get(ws_webrtc))
}

async fn ws_webrtc(
    ws: WebSocketUpgrade,
    Query(params): Query<HashMap<String, String>>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    let room = params
        .get("room")
        .cloned()
        .unwrap_or_else(|| state.room_code());
    let peer_id = params
        .get("peer")
        .cloned()
        .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string()[..8].to_string());
    ws.on_upgrade(move |socket| handle_signaling(socket, state, room, peer_id))
}

async fn handle_signaling(
    mut socket: WebSocket,
    state: Arc<AppState>,
    room: String,
    peer_id: String,
) {
    let tx = state.signaling.join(&room).await;
    let mut rx = tx.subscribe();
    let _ = socket
        .send(Message::Text(
            json!({
                "type": "signal_ready",
                "room": room,
                "peerId": peer_id,
            })
            .to_string()
            .into(),
        ))
        .await;

    loop {
        tokio::select! {
            incoming = socket.recv() => {
                let text = match incoming {
                    Some(Ok(Message::Text(t))) => t,
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => continue,
                };
                if let Ok(mut payload) = serde_json::from_str::<Value>(&text) {
                    if let Some(obj) = payload.as_object_mut() {
                        obj.insert("from".to_string(), json!(peer_id));
                    }
                    let _ = tx.send((peer_id.clone(), payload.to_string()));
                }
            }
            relayed = rx.recv() => {
                match relayed {
                    Ok((sender, body)) if sender != peer_id => {
                        if socket.send(Message::Text(body.into())).await.is_err() {
                            break;
                        }
                    }
                    Ok(_) => {}
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
}
