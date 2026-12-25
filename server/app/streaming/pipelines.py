import shutil
import subprocess
from dataclasses import dataclass

from app.config import StreamEncoderMode


@dataclass(frozen=True)
class StreamPipeline:
    name: str
    capture: str
    encoder: str
    args: list[str]


def has_ffmpeg() -> bool:
    return shutil.which("ffmpeg") is not None


def _nvenc_output_args(fps: int, bitrate_kbps: int) -> list[str]:
    gop = max(10, fps // 2)
    return [
        "-c:v", "h264_nvenc", "-preset", "p1", "-tune", "ull", "-zerolatency", "1",
        "-profile:v", "baseline", "-level", "3.1",
        "-rc", "cbr", "-b:v", f"{bitrate_kbps}k", "-maxrate", f"{bitrate_kbps}k",
        "-bufsize", f"{max(500, bitrate_kbps // 2)}k",
        "-bf", "0", "-g", str(gop), "-forced-idr", "1", "-flush_packets", "1",
        "-f", "mp4", "-movflags", "empty_moov+default_base_moof+frag_every_frame",
        "pipe:1",
    ]


def _x264_output_args(fps: int, bitrate_kbps: int) -> list[str]:
    gop = max(10, fps // 2)
    return [
        "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
        "-profile:v", "baseline", "-level", "3.1",
        "-b:v", f"{bitrate_kbps}k", "-maxrate", f"{bitrate_kbps}k",
        "-bufsize", f"{max(500, bitrate_kbps // 2)}k",
        "-bf", "0", "-g", str(gop), "-keyint_min", str(gop), "-flush_packets", "1",
        "-f", "mp4", "-movflags", "empty_moov+default_base_moof+frag_every_frame",
        "pipe:1",
    ]


def _ddagrab_input(width: int, fps: int, output_idx: int) -> list[str]:
    return [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"ddagrab=output_idx={output_idx}:framerate={fps}",
        "-vf", f"hwdownload,format=bgra,scale={width}:-2,format=yuv420p",
    ]


def _gdigrab_input(width: int, fps: int) -> list[str]:
    return [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-f", "gdigrab", "-framerate", str(fps), "-i", "desktop",
        "-vf", f"scale={width}:-2,format=yuv420p",
    ]


def build_candidate_pipelines(
    mode: StreamEncoderMode,
    width: int,
    fps: int,
    bitrate_kbps: int,
    output_idx: int,
) -> list[StreamPipeline]:
    nvenc_tail = _nvenc_output_args(fps, bitrate_kbps)
    nvenc_candidates = [
        StreamPipeline(
            name="ddagrab+h264_nvenc",
            capture="ddagrab",
            encoder="h264_nvenc",
            args=[*_ddagrab_input(width, fps, output_idx), *nvenc_tail],
        ),
        StreamPipeline(
            name="gdigrab+h264_nvenc",
            capture="gdigrab",
            encoder="h264_nvenc",
            args=[*_gdigrab_input(width, fps), *nvenc_tail],
        ),
    ]
    x264_candidate = StreamPipeline(
        name="gdigrab+libx264",
        capture="gdigrab",
        encoder="libx264",
        args=[*_gdigrab_input(width, fps), *_x264_output_args(fps, bitrate_kbps)],
    )

    if mode == "nvenc":
        return nvenc_candidates
    if mode == "x264":
        return [x264_candidate]
    return [*nvenc_candidates, x264_candidate]


def build_mjpeg_args(width: int, fps: int, output_idx: int) -> list[str]:
    safe_fps = min(fps, 15)
    safe_width = min(width, 854)
    return [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"ddagrab=output_idx={output_idx}:framerate={safe_fps}",
        "-vf", f"hwdownload,format=bgra,scale={safe_width}:-2",
        "-q:v", "8", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1",
    ]


def detect_available_encoders() -> set[str]:
    if not has_ffmpeg():
        return set()
    try:
        output = subprocess.check_output(
            ["ffmpeg", "-hide_banner", "-encoders"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=5,
        )
    except Exception:
        return set()
    return {enc for enc in ("h264_nvenc", "libx264") if enc in output}
