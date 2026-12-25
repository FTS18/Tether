use std::collections::{HashMap, HashSet};
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;

use serde_json::{json, Value};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{mpsc, Mutex};
use tokio::task::JoinHandle;
use tracing::{error, info, warn};

use crate::config::Settings;
use crate::streaming::fmp4::{extract_avc_codec_string, Fmp4BoxFramer};
use crate::streaming::pipelines::{
    build_candidate_pipelines, detect_available_encoders, has_ffmpeg, StreamPipeline,
    CREATE_NO_WINDOW,
};

#[derive(Debug, Clone)]
pub enum StreamPacket {
    Json(Value),
    Binary(Vec<u8>),
    Close,
}

struct Subscriber {
    tx: mpsc::Sender<StreamPacket>,
    needs_init: bool,
    awaiting_keyframe: bool,
}

struct Inner {
    width: u32,
    fps: u32,
    bitrate_kbps: u32,
    subs: HashMap<String, Subscriber>,
    pump: Option<JoinHandle<()>>,
    generation: u64,
    active_pipeline: Option<String>,
    init_segment: Option<Vec<u8>>,
    codec: String,
    last_error: Option<String>,
    window_start: Instant,
    window_frames: u64,
    window_bytes: usize,
    actual_fps: f64,
    actual_kbps: f64,
}

pub struct StreamManager {
    settings: Settings,
    ffmpeg_ok: bool,
    encoders: HashSet<String>,
    mjpeg_viewers: AtomicUsize,
    inner: Mutex<Inner>,
}

impl StreamManager {
    pub fn new(settings: Settings) -> Arc<Self> {
        let ffmpeg_ok = has_ffmpeg();
        let encoders = detect_available_encoders();
        Arc::new(Self {
            inner: Mutex::new(Inner {
                width: settings.stream_width,
                fps: settings.stream_fps,
                bitrate_kbps: settings.stream_bitrate_kbps,
                subs: HashMap::new(),
                pump: None,
                generation: 0,
                active_pipeline: None,
                init_segment: None,
                codec: "avc1.42c01f".to_string(),
                last_error: None,
                window_start: Instant::now(),
                window_frames: 0,
                window_bytes: 0,
                actual_fps: 0.0,
                actual_kbps: 0.0,
            }),
            settings,
            ffmpeg_ok,
            encoders,
            mjpeg_viewers: AtomicUsize::new(0),
        })
    }

    pub fn track_mjpeg_viewer(&self, delta: isize) {
        if delta >= 0 {
            self.mjpeg_viewers.fetch_add(delta as usize, Ordering::Relaxed);
        } else {
            let sub = (-delta) as usize;
            let _ = self
                .mjpeg_viewers
                .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |v| {
                    Some(v.saturating_sub(sub))
                });
        }
    }

    pub async fn status(&self) -> Value {
        let inner = self.inner.lock().await;
        let mjpeg = self.mjpeg_viewers.load(Ordering::Relaxed);
        let fmp4_running = inner.pump.as_ref().map(|h| !h.is_finished()).unwrap_or(false);
        let running = fmp4_running || mjpeg > 0;
        let pipeline = inner
            .active_pipeline
            .clone()
            .or_else(|| if mjpeg > 0 { Some("ddagrab+mjpeg".to_string()) } else { None });
        let mut enc_list: Vec<String> = self.encoders.iter().cloned().collect();
        enc_list.sort();

        json!({
            "enabled": self.settings.stream_enabled,
            "available": self.settings.stream_enabled && self.ffmpeg_ok,
            "running": running,
            "viewers": inner.subs.len() + mjpeg,
            "pipeline": pipeline,
            "codec": inner.codec,
            "width": inner.width,
            "fps": inner.fps,
            "bitrateKbps": inner.bitrate_kbps,
            "actualFps": (inner.actual_fps * 10.0).round() / 10.0,
            "actualKbps": (inner.actual_kbps * 10.0).round() / 10.0,
            "encoders": enc_list,
            "lastError": inner.last_error,
        })
    }

    fn init_meta(inner: &Inner) -> Value {
        json!({
            "type": "stream_init",
            "mime": format!("video/mp4; codecs=\"{}\"", inner.codec),
            "codec": inner.codec,
            "width": inner.width,
            "fps": inner.fps,
            "bitrateKbps": inner.bitrate_kbps,
            "pipeline": inner.active_pipeline.clone().unwrap_or_else(|| "unknown".to_string()),
        })
    }

    pub async fn subscribe(self: &Arc<Self>, viewer_id: String) -> Result<mpsc::Receiver<StreamPacket>, String> {
        let (tx, rx) = mpsc::channel::<StreamPacket>(24);
        let mut inner = self.inner.lock().await;
        if !self.settings.stream_enabled {
            return Err("Screen streaming is disabled in host settings.".to_string());
        }
        if !self.ffmpeg_ok {
            return Err("FFmpeg is not installed on the host machine.".to_string());
        }
        if inner.subs.len() >= self.settings.stream_max_viewers {
            return Err("Maximum concurrent stream viewers reached.".to_string());
        }

        let mut sub = Subscriber {
            tx,
            needs_init: true,
            awaiting_keyframe: true,
        };
        if let Some(init_seg) = &inner.init_segment {
            let meta = Self::init_meta(&inner);
            let _ = sub.tx.try_send(StreamPacket::Json(meta));
            let _ = sub.tx.try_send(StreamPacket::Binary(init_seg.clone()));
            sub.needs_init = false;
        }
        inner.subs.insert(viewer_id, sub);
        self.ensure_started_locked(&mut inner);
        Ok(rx)
    }

    pub async fn unsubscribe(&self, viewer_id: &str) {
        let handle_to_stop = {
            let mut inner = self.inner.lock().await;
            inner.subs.remove(viewer_id);
            if inner.subs.is_empty() {
                inner.generation = inner.generation.wrapping_add(1);
                inner.active_pipeline = None;
                inner.init_segment = None;
                inner.actual_fps = 0.0;
                inner.actual_kbps = 0.0;
                inner.pump.take()
            } else {
                None
            }
        };
        // Abort and await outside self.inner mutex so pump cleanup cannot deadlock.
        if let Some(handle) = handle_to_stop {
            handle.abort();
            let _ = handle.await;
        }
    }

    pub async fn update_config(
        self: &Arc<Self>,
        width: u32,
        fps: u32,
        bitrate_kbps: u32,
    ) -> Value {
        let handle_to_stop = {
            let mut inner = self.inner.lock().await;
            let changed = width != inner.width || fps != inner.fps || bitrate_kbps != inner.bitrate_kbps;
            inner.width = width;
            inner.fps = fps;
            inner.bitrate_kbps = bitrate_kbps;
            if changed && !inner.subs.is_empty() {
                inner.generation = inner.generation.wrapping_add(1);
                inner.active_pipeline = None;
                inner.init_segment = None;
                inner.actual_fps = 0.0;
                inner.actual_kbps = 0.0;
                inner.pump.take()
            } else {
                None
            }
        };
        if let Some(handle) = handle_to_stop {
            handle.abort();
            let _ = handle.await;
            let mut inner = self.inner.lock().await;
            if !inner.subs.is_empty() {
                self.ensure_started_locked(&mut inner);
            }
        }
        self.status().await
    }

    fn ensure_started_locked(self: &Arc<Self>, inner: &mut Inner) {
        if inner.pump.as_ref().map(|h| !h.is_finished()).unwrap_or(false) {
            return;
        }
        inner.generation = inner.generation.wrapping_add(1);
        let gen = inner.generation;
        inner.init_segment = None;
        inner.last_error = None;
        inner.window_start = Instant::now();
        inner.window_frames = 0;
        inner.window_bytes = 0;
        let width = inner.width;
        let fps = inner.fps;
        let bitrate = inner.bitrate_kbps;
        let mgr = Arc::clone(self);
        inner.pump = Some(tokio::spawn(async move {
            mgr.run_capture_loop(gen, width, fps, bitrate).await;
        }));
    }

    async fn run_capture_loop(self: Arc<Self>, gen: u64, width: u32, fps: u32, bitrate: u32) {
        let candidates = build_candidate_pipelines(
            &self.settings.stream_encoder,
            width,
            fps,
            bitrate,
            self.settings.stream_output_index,
        );
        for pipeline in candidates {
            if !self.encoders.contains(&pipeline.encoder) {
                continue;
            }
            if self.run_single_pipeline(gen, &pipeline, width, fps).await {
                return;
            }
            let inner = self.inner.lock().await;
            if inner.generation != gen || inner.subs.is_empty() {
                return;
            }
        }
        let msg = "No working FFmpeg capture pipeline could be started.".to_string();
        error!("{msg}");
        let mut inner = self.inner.lock().await;
        if inner.generation != gen {
            return;
        }
        inner.last_error = Some(msg.clone());
        for sub in inner.subs.values() {
            let _ = sub.tx.try_send(StreamPacket::Json(json!({
                "type": "stream_error",
                "message": msg,
            })));
            let _ = sub.tx.try_send(StreamPacket::Close);
        }
    }

    async fn run_single_pipeline(
        &self,
        gen: u64,
        pipeline: &StreamPipeline,
        width: u32,
        fps: u32,
    ) -> bool {
        let mut child = match Command::new("ffmpeg")
            .args(&pipeline.args)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            Ok(c) => c,
            Err(err) => {
                warn!("Failed starting {}: {err}", pipeline.name);
                return false;
            }
        };
        let Some(mut stdout) = child.stdout.take() else {
            let _ = child.kill().await;
            return false;
        };

        {
            let mut inner = self.inner.lock().await;
            if inner.generation != gen || inner.subs.is_empty() {
                drop(inner);
                let _ = child.kill().await;
                return true;
            }
            inner.active_pipeline = Some(pipeline.name.clone());
        }
        info!("Stream pipeline started: {} ({width}w@{fps})", pipeline.name);

        let mut framer = Fmp4BoxFramer::new();
        let mut buf = vec![0u8; 65536];
        let mut received_any = false;

        loop {
            let Ok(n) = stdout.read(&mut buf).await else {
                break;
            };
            if n == 0 {
                break;
            }
            let (new_init, fragments) = framer.feed(&buf[..n]);
            if new_init.is_none() && fragments.is_empty() {
                continue;
            }
            let mut inner = self.inner.lock().await;
            if inner.generation != gen {
                break;
            }
            if let Some(init_seg) = new_init {
                received_any = true;
                inner.codec = extract_avc_codec_string(&init_seg);
                inner.init_segment = Some(init_seg.clone());
                let meta = Self::init_meta(&inner);
                for sub in inner.subs.values_mut() {
                    sub.needs_init = false;
                    sub.awaiting_keyframe = true;
                    let _ = sub.tx.try_send(StreamPacket::Json(meta.clone()));
                    let _ = sub.tx.try_send(StreamPacket::Binary(init_seg.clone()));
                }
            }
            if !fragments.is_empty() {
                let mut fcount = 0u64;
                let mut fbytes = 0usize;
                for frag in fragments {
                    fcount += 1;
                    fbytes += frag.data.len();
                    for sub in inner.subs.values_mut() {
                        if sub.needs_init {
                            continue;
                        }
                        if sub.awaiting_keyframe {
                            if !frag.is_keyframe {
                                continue;
                            }
                            sub.awaiting_keyframe = false;
                        }
                        if sub.tx.try_send(StreamPacket::Binary(frag.data.clone())).is_err() {
                            sub.awaiting_keyframe = true;
                        }
                    }
                }
                inner.window_frames += fcount;
                inner.window_bytes += fbytes;
                let elapsed = inner.window_start.elapsed().as_secs_f64();
                if elapsed >= 1.0 {
                    inner.actual_fps = inner.window_frames as f64 / elapsed;
                    inner.actual_kbps = (inner.window_bytes as f64 * 8.0 / 1000.0) / elapsed;
                    inner.window_start = Instant::now();
                    inner.window_frames = 0;
                    inner.window_bytes = 0;
                    let stats_msg = json!({
                        "type": "stream_stats",
                        "fps": (inner.actual_fps * 10.0).round() / 10.0,
                        "kbps": (inner.actual_kbps * 10.0).round() / 10.0,
                        "pipeline": inner.active_pipeline.clone().unwrap_or_else(|| "unknown".to_string()),
                    });
                    for sub in inner.subs.values() {
                        let _ = sub.tx.try_send(StreamPacket::Json(stats_msg.clone()));
                    }
                }
            }
        }

        let _ = child.kill().await;
        let mut inner = self.inner.lock().await;
        if inner.generation == gen {
            inner.active_pipeline = None;
            inner.actual_fps = 0.0;
            inner.actual_kbps = 0.0;
        }
        received_any
    }

    pub async fn shutdown(&self) {
        let handle = {
            let mut inner = self.inner.lock().await;
            inner.generation = inner.generation.wrapping_add(1);
            for sub in inner.subs.values() {
                let _ = sub.tx.try_send(StreamPacket::Close);
            }
            inner.subs.clear();
            inner.active_pipeline = None;
            inner.pump.take()
        };
        if let Some(h) = handle {
            h.abort();
            let _ = h.await;
        }
    }
}
