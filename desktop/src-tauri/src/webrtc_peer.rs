use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::json;
use str0m::change::SdpOffer;
use str0m::format::Codec;
use str0m::media::{MediaKind, MediaTime, Mid, Pt};
use str0m::net::{Protocol, Receive};
use str0m::{Candidate, Event, Input, Output, Rtc};
use tokio::net::UdpSocket;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tracing::{info, warn};

use crate::domain::ClientMessage;
use crate::server::state::AppState;
use crate::streaming::h264::spawn_h264_stream;
use crate::stun::discover_srflx_addr;

const DEFAULT_STUN_HOST: &str = "stun.l.google.com:19302";
const STUN_TIMEOUT: Duration = Duration::from_millis(600);

pub enum PeerSignal {
    Ice(String),
    SendData(String),
    SetVideo(bool),
    Close,
}

/// Manages str0m Sans-IO WebRTC DataChannel + H.264 RTP video peers.
pub struct WebRtcPeerManager {
    peers: HashMap<String, mpsc::UnboundedSender<PeerSignal>>,
    video_active: bool,
}

impl Default for WebRtcPeerManager {
    fn default() -> Self {
        Self::new()
    }
}

impl WebRtcPeerManager {
    pub fn new() -> Self {
        Self {
            peers: HashMap::new(),
            video_active: false,
        }
    }

    pub fn handle_offer(
        &mut self,
        peer_id: String,
        sdp: String,
        state: Arc<AppState>,
        out_tx: mpsc::UnboundedSender<WsMessage>,
    ) {
        if let Some(prev) = self.peers.remove(&peer_id) {
            let _ = prev.send(PeerSignal::Close);
        }
        let (sig_tx, sig_rx) = mpsc::unbounded_channel();
        if self.video_active {
            let _ = sig_tx.send(PeerSignal::SetVideo(true));
        }
        self.peers.insert(peer_id.clone(), sig_tx);
        tokio::spawn(async move {
            if let Err(err) = run_peer(peer_id.clone(), sdp, state, out_tx, sig_rx).await {
                warn!("WebRTC peer {peer_id} ended: {err}");
            }
        });
    }

    pub fn handle_ice(&self, peer_id: &str, candidate_line: &str) {
        if let Some(tx) = self.peers.get(peer_id) {
            let _ = tx.send(PeerSignal::Ice(candidate_line.to_string()));
        }
    }

    pub fn set_video_all(&mut self, enabled: bool) {
        if self.video_active == enabled {
            return;
        }
        self.video_active = enabled;
        for tx in self.peers.values() {
            let _ = tx.send(PeerSignal::SetVideo(enabled));
        }
    }

    pub fn remove_peer(&mut self, peer_id: &str) {
        if let Some(tx) = self.peers.remove(peer_id) {
            let _ = tx.send(PeerSignal::Close);
        }
    }

    pub fn shutdown(&mut self) {
        self.video_active = false;
        for (_, tx) in self.peers.drain() {
            let _ = tx.send(PeerSignal::Close);
        }
    }
}

/// Pick the local candidate whose address family and /24 prefix best match the remote peer.
pub fn select_local_dest(
    remote: SocketAddr,
    locals: &[SocketAddr],
    fallback: SocketAddr,
) -> SocketAddr {
    if let IpAddr::V4(r) = remote.ip() {
        let ro = r.octets();
        if let Some(exact24) = locals
            .iter()
            .find(|addr| matches!(addr.ip(), IpAddr::V4(l) if l.octets()[..3] == ro[..3]))
        {
            return *exact24;
        }
        if let Some(exact16) = locals
            .iter()
            .find(|addr| matches!(addr.ip(), IpAddr::V4(l) if l.octets()[..2] == ro[..2]))
        {
            return *exact16;
        }
    }
    locals
        .iter()
        .find(|addr| addr.is_ipv4() == remote.is_ipv4())
        .copied()
        .unwrap_or(fallback)
}

async fn run_peer(
    peer_id: String,
    offer_sdp: String,
    state: Arc<AppState>,
    out_tx: mpsc::UnboundedSender<WsMessage>,
    mut sig_rx: mpsc::UnboundedReceiver<PeerSignal>,
) -> Result<(), String> {
    let socket = UdpSocket::bind("0.0.0.0:0")
        .await
        .map_err(|e| format!("UDP bind failed: {e}"))?;
    let local_port = socket
        .local_addr()
        .map_err(|e| format!("local_addr failed: {e}"))?
        .port();

    let mut rtc = Rtc::new(Instant::now());
    let ips = state.lan_ips.read().map(|v| v.clone()).unwrap_or_default();
    let fallback_addr = SocketAddr::from(([127, 0, 0, 1], local_port));
    let mut local_addrs: Vec<SocketAddr> = Vec::new();
    for ip_str in &ips {
        if let Ok(ip) = ip_str.parse::<IpAddr>() {
            let addr = SocketAddr::new(ip, local_port);
            if let Ok(cand) = Candidate::host(addr, Protocol::Udp) {
                rtc.add_local_candidate(cand);
                local_addrs.push(addr);
            }
        }
    }

    // Gather a single STUN srflx candidate on the same socket for cross-NAT connectivity.
    if let Some(srflx) = discover_srflx_addr(&socket, DEFAULT_STUN_HOST, STUN_TIMEOUT).await {
        let base = local_addrs
            .iter()
            .find(|a| a.is_ipv4() == srflx.is_ipv4())
            .copied()
            .unwrap_or(fallback_addr);
        if let Ok(cand) = Candidate::server_reflexive(srflx, base, Protocol::Udp) {
            rtc.add_local_candidate(cand);
            info!("WebRTC STUN srflx candidate {srflx} added for {peer_id}");
        }
    }

    let offer = SdpOffer::from_sdp_string(&offer_sdp)
        .map_err(|e| format!("Invalid SDP offer: {e}"))?;
    let answer = rtc
        .sdp_api()
        .accept_offer(offer)
        .map_err(|e| format!("accept_offer failed: {e}"))?;

    let answer_msg = json!({
        "type": "answer",
        "to": peer_id,
        "sdp": { "type": "answer", "sdp": answer.to_sdp_string() },
    });
    let _ = out_tx.send(WsMessage::Text(answer_msg.to_string().into()));
    info!("WebRTC P2P answer sent to {peer_id} (UDP port {local_port})");

    let mut buf = vec![0u8; 2048];
    let mut active_cid = None;
    let mut client_id: Option<String> = None;
    let mut connected = false;
    let mut video_mid: Option<Mid> = None;
    let mut video_pt: Option<Pt> = None;
    let mut video_enabled = false;
    let mut h264_rx: Option<mpsc::Receiver<Vec<u8>>> = None;
    let stream_start = Instant::now();

    loop {
        let timeout = loop {
            match rtc.poll_output().map_err(|e| format!("poll_output: {e}"))? {
                Output::Timeout(t) => break t,
                Output::Transmit(tx) => {
                    let _ = socket.send_to(&tx.contents, tx.destination).await;
                }
                Output::Event(ev) => match ev {
                    Event::Connected => {
                        connected = true;
                        info!("WebRTC P2P DTLS connected for {peer_id}");
                        if video_enabled && video_mid.is_some() && h264_rx.is_none() {
                            h264_rx = spawn_h264_stream(&state.settings);
                        }
                    }
                    Event::MediaAdded(media) if media.kind == MediaKind::Video => {
                        if let Some(writer) = rtc.writer(media.mid) {
                            let h264_pt = writer
                                .payload_params()
                                .find(|p| p.spec().codec == Codec::H264)
                                .map(|p| p.pt());
                            if let Some(pt) = h264_pt {
                                video_mid = Some(media.mid);
                                video_pt = Some(pt);
                                info!("WebRTC H.264 video track ready for {peer_id} (pt={pt:?})");
                            }
                        }
                    }
                    Event::ChannelOpen(cid, label) => {
                        if label == "gamepad" {
                            info!("WebRTC gamepad DataChannel open for {peer_id}");
                            active_cid = Some(cid);
                        }
                    }
                    Event::ChannelData(data) => {
                        if let Ok(text) = std::str::from_utf8(&data.data) {
                            handle_dc_message(&state, &mut rtc, data.id, text, &mut client_id);
                        }
                    }
                    Event::ChannelClose(cid) => {
                        if active_cid == Some(cid) {
                            active_cid = None;
                        }
                    }
                    _ => {}
                },
            }
        };

        if video_enabled && connected && video_mid.is_some() && h264_rx.is_none() {
            h264_rx = spawn_h264_stream(&state.settings);
        } else if !video_enabled && h264_rx.is_some() {
            h264_rx = None;
        }

        let wait = timeout
            .saturating_duration_since(Instant::now())
            .min(Duration::from_millis(50));

        tokio::select! {
            _ = tokio::time::sleep(wait) => {
                let _ = rtc.handle_input(Input::Timeout(Instant::now()));
            }
            frame = async {
                match h264_rx.as_mut() {
                    Some(rx) => rx.recv().await,
                    None => std::future::pending::<Option<Vec<u8>>>().await,
                }
            } => {
                match frame {
                    Some(au) => {
                        if let (Some(mid), Some(pt)) = (video_mid, video_pt) {
                            if let Some(writer) = rtc.writer(mid) {
                                let now = Instant::now();
                                let rtp_time = MediaTime::from_micros(
                                    now.duration_since(stream_start).as_micros() as u64,
                                );
                                let _ = writer.write(pt, now, rtp_time, au);
                            }
                        }
                    }
                    None => {
                        h264_rx = None;
                    }
                }
            }
            recv = socket.recv_from(&mut buf) => {
                if let Ok((n, src)) = recv {
                    if let Ok(contents) = buf[..n].try_into() {
                        let rx = Receive {
                            proto: Protocol::Udp,
                            source: src,
                            destination: select_local_dest(src, &local_addrs, fallback_addr),
                            contents,
                        };
                        let _ = rtc.handle_input(Input::Receive(Instant::now(), rx));
                    }
                }
            }
            sig = sig_rx.recv() => {
                match sig {
                    Some(PeerSignal::Ice(line)) => {
                        if let Ok(cand) = Candidate::from_sdp_string(&line) {
                            rtc.add_remote_candidate(cand);
                        }
                    }
                    Some(PeerSignal::SetVideo(enabled)) => {
                        video_enabled = enabled;
                    }
                    Some(PeerSignal::SendData(msg)) => {
                        if let Some(cid) = active_cid {
                            if let Some(mut ch) = rtc.channel(cid) {
                                let _ = ch.write(false, msg.as_bytes());
                            }
                        }
                    }
                    Some(PeerSignal::Close) | None => break,
                }
            }
        }
    }

    Ok(())
}

fn handle_dc_message(
    state: &Arc<AppState>,
    rtc: &mut Rtc,
    cid: str0m::channel::ChannelId,
    text: &str,
    client_id: &mut Option<String>,
) {
    let Ok(msg) = serde_json::from_str::<ClientMessage>(text) else {
        return;
    };
    match msg {
        ClientMessage::Join {
            client_id: cid_str, ..
        } => {
            *client_id = Some(cid_str);
        }
        ClientMessage::Ping { ts } => {
            if let Some(mut ch) = rtc.channel(cid) {
                let pong = json!({ "type": "pong", "ts": ts }).to_string();
                let _ = ch.write(false, pong.as_bytes());
            }
        }
        ClientMessage::Input { seq, state: snap } => {
            if let Some(ref cid_str) = client_id {
                if let Some(slot) = state.slot_manager.get_slot_for_client(cid_str) {
                    state.slot_manager.apply_input(slot, cid_str, seq, &snap);
                }
            }
        }
        ClientMessage::SetPreferences { .. } => {}
    }
}
