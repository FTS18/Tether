use std::process::Stdio;

use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::mpsc;

use crate::config::Settings;
use crate::streaming::pipelines::{build_mjpeg_args, has_ffmpeg, CREATE_NO_WINDOW};

const SOI: [u8; 2] = [0xFF, 0xD8];
const EOI: [u8; 2] = [0xFF, 0xD9];

fn find_marker(haystack: &[u8], marker: [u8; 2], start: usize) -> Option<usize> {
    haystack
        .get(start..)?
        .windows(2)
        .position(|w| w == marker)
        .map(|p| p + start)
}

pub fn spawn_mjpeg_stream(settings: &Settings) -> Option<mpsc::Receiver<Vec<u8>>> {
    spawn_jpeg_internal(settings, true)
}

/// Emits raw JPEG frames without multipart headers (used by binary WebSocket relay).
pub fn spawn_raw_jpeg_stream(settings: &Settings) -> Option<mpsc::Receiver<Vec<u8>>> {
    spawn_jpeg_internal(settings, false)
}

fn spawn_jpeg_internal(settings: &Settings, multipart: bool) -> Option<mpsc::Receiver<Vec<u8>>> {
    if !settings.stream_enabled || !has_ffmpeg() {
        return None;
    }
    let args = build_mjpeg_args(
        settings.stream_width,
        settings.stream_fps,
        settings.stream_output_index,
    );
    let (tx, rx) = mpsc::channel::<Vec<u8>>(4);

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

        let mut buf = Vec::with_capacity(65536);
        let mut chunk = [0u8; 32768];
        loop {
            let Ok(n) = stdout.read(&mut chunk).await else {
                break;
            };
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
            loop {
                let Some(start) = find_marker(&buf, SOI, 0) else {
                    buf.clear();
                    break;
                };
                let Some(end) = find_marker(&buf, EOI, start + 2) else {
                    if start > 0 {
                        buf.drain(..start);
                    }
                    break;
                };
                let jpeg: Vec<u8> = buf.drain(..end + 2).skip(start).collect();
                let payload = if multipart {
                    let mut frame = Vec::with_capacity(jpeg.len() + 96);
                    frame.extend_from_slice(
                        format!(
                            "--tetherframe\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\n\r\n",
                            jpeg.len()
                        )
                        .as_bytes(),
                    );
                    frame.extend_from_slice(&jpeg);
                    frame.extend_from_slice(b"\r\n");
                    frame
                } else {
                    jpeg
                };
                if tx.is_closed() {
                    let _ = child.kill().await;
                    return;
                }
                let _ = tx.try_send(payload);
            }
        }
        let _ = child.kill().await;
    });

    Some(rx)
}
