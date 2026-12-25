use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::mpsc;
use tracing::{info, warn};
use wasapi::{get_default_device, initialize_mta, Direction, SampleType, StreamMode, WaveFormat};

const TARGET_SAMPLE_RATE: u32 = 24_000;

pub struct AudioLoopbackManager {
    enabled: bool,
    available: bool,
    device_name: Mutex<Option<String>>,
    last_error: Mutex<Option<String>>,
    subs: Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>,
    stop_flag: Arc<AtomicBool>,
    running: Arc<AtomicBool>,
}

impl AudioLoopbackManager {
    pub fn new(enabled: bool) -> Arc<Self> {
        let (available, dev_name, err) = if enabled {
            probe_default_render()
        } else {
            (false, None, Some("Audio disabled in settings.".to_string()))
        };
        Arc::new(Self {
            enabled,
            available,
            device_name: Mutex::new(dev_name),
            last_error: Mutex::new(err),
            subs: Arc::new(Mutex::new(HashMap::new())),
            stop_flag: Arc::new(AtomicBool::new(false)),
            running: Arc::new(AtomicBool::new(false)),
        })
    }

    pub fn status(&self) -> Value {
        let listeners = self.subs.lock().map(|m| m.len()).unwrap_or(0);
        let device = self.device_name.lock().ok().and_then(|g| g.clone());
        let last_error = self.last_error.lock().ok().and_then(|g| g.clone());
        json!({
            "enabled": self.enabled,
            "available": self.available,
            "running": self.running.load(Ordering::Relaxed),
            "listeners": listeners,
            "sampleRate": TARGET_SAMPLE_RATE,
            "channels": 2,
            "device": device,
            "lastError": last_error,
        })
    }

    pub fn subscribe(&self, viewer_id: String) -> Result<mpsc::Receiver<Vec<u8>>, String> {
        if !self.enabled || !self.available {
            let reason = self
                .last_error
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .unwrap_or_else(|| "Audio loopback is unavailable.".to_string());
            return Err(reason);
        }
        let (tx, rx) = mpsc::channel(16);
        if let Ok(mut subs) = self.subs.lock() {
            subs.insert(viewer_id, tx);
        }
        if !self.running.swap(true, Ordering::SeqCst) {
            self.stop_flag.store(false, Ordering::SeqCst);
            let subs = Arc::clone(&self.subs);
            let stop = Arc::clone(&self.stop_flag);
            let running = Arc::clone(&self.running);
            let err_slot = self.last_error.lock().ok().map(|_| ());
            let _ = err_slot;
            thread::Builder::new()
                .name("wasapi-loopback".to_string())
                .spawn(move || {
                    capture_worker(subs, stop, running);
                })
                .ok();
        }
        Ok(rx)
    }

    pub fn unsubscribe(&self, viewer_id: &str) {
        if let Ok(mut subs) = self.subs.lock() {
            subs.remove(viewer_id);
            if subs.is_empty() {
                self.stop_flag.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn shutdown(&self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Ok(mut subs) = self.subs.lock() {
            subs.clear();
        }
    }
}

fn probe_default_render() -> (bool, Option<String>, Option<String>) {
    let handle = thread::spawn(|| {
        let _ = initialize_mta();
        let dev = get_default_device(&Direction::Render).map_err(|e| e.to_string())?;
        let name = dev.get_friendlyname().ok();
        Ok::<Option<String>, String>(name)
    });
    match handle.join() {
        Ok(Ok(name)) => (true, name, None),
        Ok(Err(e)) => (false, None, Some(format!("Audio loopback unavailable: {e}"))),
        Err(_) => (false, None, Some("Audio probe panicked.".to_string())),
    }
}

fn capture_worker(
    subs: Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>,
    stop: Arc<AtomicBool>,
    running: Arc<AtomicBool>,
) {
    let _ = initialize_mta();
    let res = run_loop(&subs, &stop);
    if let Err(err) = res {
        warn!("WASAPI loopback worker exited: {err}");
    }
    running.store(false, Ordering::SeqCst);
}

fn run_loop(
    subs: &Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>,
    stop: &Arc<AtomicBool>,
) -> Result<(), String> {
    let dev = get_default_device(&Direction::Render).map_err(|e| e.to_string())?;
    let mut audio_client = dev.get_iaudioclient().map_err(|e| e.to_string())?;
    let mix = audio_client.get_mixformat().map_err(|e| e.to_string())?;
    let src_rate = mix.get_samplespersec();
    let src_channels = mix.get_nchannels() as usize;
    let is_float = mix.get_subformat().map(|s| s == SampleType::Float).unwrap_or(true);
    let desired = WaveFormat::new(
        if is_float { 32 } else { 16 },
        if is_float { 32 } else { 16 },
        &if is_float { SampleType::Float } else { SampleType::Int },
        src_rate as usize,
        src_channels.max(1).min(2),
        None,
    );
    let (def_period, _) = audio_client.get_device_period().map_err(|e| e.to_string())?;
    let mode = StreamMode::PollingShared {
        autoconvert: true,
        buffer_duration_hns: def_period * 2,
    };
    audio_client
        .initialize_client(&desired, &Direction::Capture, &mode)
        .map_err(|e| e.to_string())?;
    let capture = audio_client
        .get_audiocaptureclient()
        .map_err(|e| e.to_string())?;
    audio_client.start_stream().map_err(|e| e.to_string())?;
    info!("WASAPI loopback started ({src_rate}Hz {}ch)", src_channels.min(2));

    let factor = ((src_rate as f32 / TARGET_SAMPLE_RATE as f32).round() as usize).max(1);
    let mut scratch = Vec::<u8>::with_capacity(16384);
    while !stop.load(Ordering::Relaxed) {
        scratch.clear();
        let mut dq = std::collections::VecDeque::<u8>::new();
        if capture.read_from_device_to_deque(&mut dq).is_ok() && !dq.is_empty() {
            scratch.extend(dq);
            let pcm = convert_to_i16_stereo(&scratch, src_channels.max(1).min(2), is_float, factor);
            if !pcm.is_empty() {
                if let Ok(map) = subs.lock() {
                    for tx in map.values() {
                        let _ = tx.try_send(pcm.clone());
                    }
                }
            }
        } else {
            thread::sleep(Duration::from_millis(10));
        }
    }
    let _ = audio_client.stop_stream();
    Ok(())
}

fn convert_to_i16_stereo(raw: &[u8], channels: usize, is_float: bool, factor: usize) -> Vec<u8> {
    let bps = if is_float { 4 } else { 2 };
    let frame_bytes = channels * bps;
    if frame_bytes == 0 || raw.len() < frame_bytes {
        return Vec::new();
    }
    let total_frames = raw.len() / frame_bytes;
    let out_frames = total_frames / factor;
    if out_frames == 0 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(out_frames * 4);
    for f_idx in 0..out_frames {
        let mut acc_l = 0.0f32;
        let mut acc_r = 0.0f32;
        for step in 0..factor {
            let base = (f_idx * factor + step) * frame_bytes;
            let (l, r) = if is_float {
                let l_val = f32::from_le_bytes([raw[base], raw[base + 1], raw[base + 2], raw[base + 3]]);
                let r_val = if channels >= 2 {
                    f32::from_le_bytes([raw[base + 4], raw[base + 5], raw[base + 6], raw[base + 7]])
                } else {
                    l_val
                };
                (l_val, r_val)
            } else {
                let l_val = i16::from_le_bytes([raw[base], raw[base + 1]]) as f32 / 32767.0;
                let r_val = if channels >= 2 {
                    i16::from_le_bytes([raw[base + 2], raw[base + 3]]) as f32 / 32767.0
                } else {
                    l_val
                };
                (l_val, r_val)
            };
            acc_l += l;
            acc_r += r;
        }
        let sl = ((acc_l / factor as f32).clamp(-1.0, 1.0) * 32767.0) as i16;
        let sr = ((acc_r / factor as f32).clamp(-1.0, 1.0) * 32767.0) as i16;
        out.extend_from_slice(&sl.to_le_bytes());
        out.extend_from_slice(&sr.to_le_bytes());
    }
    out
}
