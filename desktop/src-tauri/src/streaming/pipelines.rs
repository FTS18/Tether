use std::collections::HashSet;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};

pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct StreamPipeline {
    pub name: String,
    pub encoder: String,
    pub args: Vec<String>,
}

pub fn has_ffmpeg() -> bool {
    Command::new("ffmpeg")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn detect_available_encoders() -> HashSet<String> {
    let mut found = HashSet::new();
    let Ok(out) = Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return found;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    for enc in ["h264_nvenc", "libx264"] {
        if text.contains(enc) {
            found.insert(enc.to_string());
        }
    }
    found
}

fn nvenc_tail(fps: u32, bitrate_kbps: u32) -> Vec<String> {
    let gop = (fps / 2).max(10).to_string();
    let br = format!("{bitrate_kbps}k");
    let buf = format!("{}k", (bitrate_kbps / 2).max(500));
    [
        "-c:v", "h264_nvenc", "-preset", "p1", "-tune", "ull", "-zerolatency", "1",
        "-profile:v", "baseline", "-level", "3.1",
        "-rc", "cbr", "-b:v", &br, "-maxrate", &br, "-bufsize", &buf,
        "-bf", "0", "-g", &gop, "-forced-idr", "1", "-flush_packets", "1",
        "-f", "mp4", "-movflags", "empty_moov+default_base_moof+frag_every_frame",
        "pipe:1",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

fn x264_tail(fps: u32, bitrate_kbps: u32) -> Vec<String> {
    let gop = (fps / 2).max(10).to_string();
    let br = format!("{bitrate_kbps}k");
    let buf = format!("{}k", (bitrate_kbps / 2).max(500));
    [
        "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
        "-profile:v", "baseline", "-level", "3.1",
        "-b:v", &br, "-maxrate", &br, "-bufsize", &buf,
        "-bf", "0", "-g", &gop, "-keyint_min", &gop, "-flush_packets", "1",
        "-f", "mp4", "-movflags", "empty_moov+default_base_moof+frag_every_frame",
        "pipe:1",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}

fn ddagrab_head(width: u32, fps: u32, output_idx: u32) -> Vec<String> {
    vec![
        "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i",
    ]
    .into_iter()
    .map(str::to_string)
    .chain([
        format!("ddagrab=output_idx={output_idx}:framerate={fps}"),
        "-vf".to_string(),
        format!("hwdownload,format=bgra,scale={width}:-2,format=yuv420p"),
    ])
    .collect()
}

fn gdigrab_head(width: u32, fps: u32) -> Vec<String> {
    vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "gdigrab".to_string(),
        "-framerate".to_string(),
        fps.to_string(),
        "-i".to_string(),
        "desktop".to_string(),
        "-vf".to_string(),
        format!("scale={width}:-2,format=yuv420p"),
    ]
}

pub fn build_candidate_pipelines(
    mode: &str,
    width: u32,
    fps: u32,
    bitrate_kbps: u32,
    output_idx: u32,
) -> Vec<StreamPipeline> {
    let mut nvenc_dda = ddagrab_head(width, fps, output_idx);
    nvenc_dda.extend(nvenc_tail(fps, bitrate_kbps));
    let mut nvenc_gdi = gdigrab_head(width, fps);
    nvenc_gdi.extend(nvenc_tail(fps, bitrate_kbps));
    let mut x264_gdi = gdigrab_head(width, fps);
    x264_gdi.extend(x264_tail(fps, bitrate_kbps));

    let p_nv_dda = StreamPipeline {
        name: "ddagrab+h264_nvenc".to_string(),
        encoder: "h264_nvenc".to_string(),
        args: nvenc_dda,
    };
    let p_nv_gdi = StreamPipeline {
        name: "gdigrab+h264_nvenc".to_string(),
        encoder: "h264_nvenc".to_string(),
        args: nvenc_gdi,
    };
    let p_x264 = StreamPipeline {
        name: "gdigrab+libx264".to_string(),
        encoder: "libx264".to_string(),
        args: x264_gdi,
    };

    match mode {
        "nvenc" => vec![p_nv_dda, p_nv_gdi],
        "x264" => vec![p_x264],
        _ => vec![p_nv_dda, p_nv_gdi, p_x264],
    }
}

pub fn build_mjpeg_args(width: u32, fps: u32, output_idx: u32) -> Vec<String> {
    let safe_fps = fps.min(15);
    let safe_width = width.min(854);
    vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        format!("ddagrab=output_idx={output_idx}:framerate={safe_fps}"),
        "-vf".to_string(),
        format!("hwdownload,format=bgra,scale={safe_width}:-2"),
        "-q:v".to_string(),
        "8".to_string(),
        "-f".to_string(),
        "image2pipe".to_string(),
        "-vcodec".to_string(),
        "mjpeg".to_string(),
        "pipe:1".to_string(),
    ]
}
