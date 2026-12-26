use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::net::UdpSocket;
use tokio::sync::broadcast;
use tracing::{debug, info, warn};

use crate::server::state::AppState;

pub const DISCOVERY_PORT: u16 = 45876;
pub const DISCOVERY_PROBE: &[u8] = b"TETHER_DISCOVER";
const BEACON_INTERVAL_SECS: u64 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryBeacon {
    pub r#type: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub http_port: u16,
    pub scheme: String,
    pub version: String,
    pub pin_required: bool,
    pub build_id: String,
    pub deep_link: String,
}

pub fn build_beacon(state: &AppState) -> DiscoveryBeacon {
    let host = state.primary_lan_ip();
    let port = state.settings.port;
    let http_port = state.settings.http_port;
    let host_name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Tether PC".to_string());
    DiscoveryBeacon {
        r#type: "tether_host".to_string(),
        name: host_name,
        deep_link: format!("tether://pair?host={host}&port={http_port}&scheme=http"),
        host,
        port,
        http_port,
        scheme: "https".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        pin_required: !state.verify_pin(None),
        build_id: state.current_build_id(),
    }
}

pub fn spawn_discovery_service(state: Arc<AppState>, mut stop_rx: broadcast::Receiver<()>) {
    tokio::spawn(async move {
        let bind_addr: SocketAddr = format!("0.0.0.0:{DISCOVERY_PORT}")
            .parse()
            .expect("valid discovery addr");
        let socket = match UdpSocket::bind(bind_addr).await {
            Ok(sock) => sock,
            Err(err) => {
                warn!("LAN UDP discovery unavailable on port {DISCOVERY_PORT}: {err}");
                return;
            }
        };
        let _ = socket.set_broadcast(true);
        info!("LAN auto-discovery listening on UDP {DISCOVERY_PORT}");

        let broadcast_addr: SocketAddr = format!("255.255.255.255:{DISCOVERY_PORT}")
            .parse()
            .expect("valid broadcast addr");
        let mut recv_buf = [0u8; 512];
        let mut tick = tokio::time::interval(Duration::from_secs(BEACON_INTERVAL_SECS));

        loop {
            tokio::select! {
                _ = stop_rx.recv() => break,
                _ = tick.tick() => {
                    if let Ok(payload) = serde_json::to_vec(&build_beacon(&state)) {
                        let _ = socket.send_to(&payload, broadcast_addr).await;
                    }
                }
                res = socket.recv_from(&mut recv_buf) => {
                    let Ok((len, peer)) = res else {
                        continue;
                    };
                    let msg = &recv_buf[..len];
                    if msg.starts_with(DISCOVERY_PROBE) {
                        if let Ok(payload) = serde_json::to_vec(&build_beacon(&state)) {
                            if let Err(err) = socket.send_to(&payload, peer).await {
                                debug!("Failed replying to discovery probe from {peer}: {err}");
                            }
                        }
                    }
                }
            }
        }
    });
}
