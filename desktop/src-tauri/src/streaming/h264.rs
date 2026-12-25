use std::process::Stdio;

use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::mpsc;

use crate::config::Settings;
use crate::streaming::pipelines::{detect_available_encoders, has_ffmpeg, CREATE_NO_WINDOW};

/// Splits raw H.264 Annex-B bytes into complete access units so str0m's
/// H264Packetizer receives SPS/PPS paired with the following IDR/slice frame.
pub struct AnnexBChunker {
    buf: Vec<u8>,
    pending_au: Vec<u8>,
}

impl Default for AnnexBChunker {
    fn default() -> Self {
        Self::new()
    }
}

impl AnnexBChunker {
    pub fn new() -> Self {
        Self {
            buf: Vec::with_capacity(131_072),
            pending_au: Vec::with_capacity(131_072),
        }
    }

    pub fn feed(&mut self, data: &[u8]) -> Vec<Vec<u8>> {
        self.buf.extend_from_slice(data);
        let mut out = Vec::new();
        let mut offsets = Vec::new();
        let mut i = 0usize;
        while i + 3 < self.buf.len() {
            if self.buf[i] == 0 && self.buf[i + 1] == 0 {
                if self.buf[i + 2] == 1 {
                    offsets.push((i, 3usize));
                    i += 3;
                    continue;
                }
                if i + 4 < self.buf.len() && self.buf[i + 2] == 0 && self.buf[i + 3] == 1 {
                    offsets.push((i, 4usize));
                    i += 4;
                    continue;
                }
            }
            i += 1;
        }
        if offsets.len() < 2 {
            return out;
        }

        let mut consumed = 0usize;
        for pair in offsets.windows(2) {
            let (start, sc_len) = pair[0];
            let (next_start, _) = pair[1];
            let nal_type = self.buf[start + sc_len] & 0x1F;
            let nal_bytes = &self.buf[start..next_start];
            // Flush previous access unit when a new picture slice starts after a slice.
            if matches!(nal_type, 1 | 5) && self.has_slice_in_pending() {
                out.push(std::mem::take(&mut self.pending_au));
            }
            self.pending_au.extend_from_slice(nal_bytes);
            if matches!(nal_type, 1 | 5) {
                out.push(std::mem::take(&mut self.pending_au));
            }
            consumed = next_start;
        }
        if consumed > 0 {
            self.buf.drain(..consumed);
        }
        out
    }

    fn has_slice_in_pending(&self) -> bool {
        let mut i = 0usize;
        while i + 4 < self.pending_au.len() {
            let sc = if self.pending_au[i] == 0 && self.pending_au[i + 1] == 0 {
                if self.pending_au[i + 2] == 1 {
                    Some(3usize)
                } else if self.pending_au[i + 2] == 0 && self.pending_au[i + 3] == 1 {
                    Some(4usize)
                } else {
                    None
                }
            } else {
                None
            };
            if let Some(len) = sc {
                if i + len < self.pending_au.len() {
                    let nt = self.pending_au[i + len] & 0x1F;
                    if matches!(nt, 1 | 5) {
                        return true;
                    }
                }
                i += len;
                continue;
            }
            i += 1;
        }
        false
    }
}

fn build_h264_annexb_args(settings: &Settings, use_nvenc: bool) -> Vec<String> {
    let fps = settings.stream_fps.clamp(15, 60);
    let width = settings.stream_width.clamp(640, 1280);
    let gop = (fps / 2).max(15).to_string();
    let br = format!("{}k", settings.stream_bitrate_kbps.clamp(800, 6000));
    let buf = format!("{}k", (settings.stream_bitrate_kbps / 2).clamp(500, 3000));

    let mut args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
    ];
    if use_nvenc {
        args.extend([
            "-f".into(), "lavfi".into(), "-i".into(),
            format!("ddagrab=output_idx={}:framerate={fps}", settings.stream_output_index),
            "-vf".into(), format!("hwdownload,format=bgra,scale={width}:-2,format=yuv420p"),
            "-c:v".into(), "h264_nvenc".into(), "-preset".into(), "p1".into(),
            "-tune".into(), "ull".into(), "-zerolatency".into(), "1".into(),
            "-profile:v".into(), "baseline".into(), "-level".into(), "3.1".into(),
            "-rc".into(), "cbr".into(), "-b:v".into(), br, "-maxrate".into(), format!("{}k", settings.stream_bitrate_kbps.clamp(800, 6000)),
            "-bufsize".into(), buf, "-bf".into(), "0".into(), "-g".into(), gop,
            "-forced-idr".into(), "1".into(), "-repeat_headers".into(), "1".into(),
            "-f".into(), "h264".into(), "pipe:1".into(),
        ]);
    } else {
        args.extend([
            "-f".into(), "gdigrab".into(), "-framerate".into(), fps.to_string(),
            "-i".into(), "desktop".into(),
            "-vf".into(), format!("scale={width}:-2,format=yuv420p"),
            "-c:v".into(), "libx264".into(), "-preset".into(), "ultrafast".into(),
            "-tune".into(), "zerolatency".into(),
            "-profile:v".into(), "baseline".into(), "-level".into(), "3.1".into(),
            "-x264-params".into(), "repeat-headers=1:annexb=1:scenecut=0".into(),
            "-b:v".into(), br, "-maxrate".into(), format!("{}k", settings.stream_bitrate_kbps.clamp(800, 6000)),
            "-bufsize".into(), buf, "-bf".into(), "0".into(), "-g".into(), gop,
            "-f".into(), "h264".into(), "pipe:1".into(),
        ]);
    }
    args
}

pub fn spawn_h264_stream(settings: &Settings) -> Option<mpsc::Receiver<Vec<u8>>> {
    if !settings.stream_enabled || !has_ffmpeg() {
        return None;
    }
    let encoders = detect_available_encoders();
    let use_nvenc = encoders.contains("h264_nvenc");
    let args = build_h264_annexb_args(settings, use_nvenc);
    let (tx, rx) = mpsc::channel::<Vec<u8>>(8);

    tokio::spawn(async move {
        let mut child = match Command::new("ffmpeg")
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            Ok(c) => c,
            Err(_) => return,
        };
        let Some(mut stdout) = child.stdout.take() else {
            let _ = child.kill().await;
            return;
        };

        let mut chunker = AnnexBChunker::new();
        let mut raw = [0u8; 32_768];
        loop {
            let Ok(n) = stdout.read(&mut raw).await else {
                break;
            };
            if n == 0 {
                break;
            }
            for au in chunker.feed(&raw[..n]) {
                if tx.is_closed() {
                    let _ = child.kill().await;
                    return;
                }
                let _ = tx.try_send(au);
            }
        }
        let _ = child.kill().await;
    });

    Some(rx)
}
