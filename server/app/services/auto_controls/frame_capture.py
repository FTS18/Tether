import asyncio
import logging
import tempfile
from pathlib import Path

from app.streaming.pipelines import has_ffmpeg
from app.streaming.proc_utils import spawn_quiet_process, terminate_process

logger = logging.getLogger(__name__)

_CAPTURE_TIMEOUT_SECONDS = 5.0


def _build_capture_args(
    backend: str,
    output_idx: int,
    out_path: Path,
    scale_width: int | None,
    crop_bottom_ratio: float | None,
) -> list[str]:
    filters: list[str] = []
    if backend == "ddagrab":
        filters.extend(["hwdownload", "format=bgra"])
    if crop_bottom_ratio is not None and 0.1 < crop_bottom_ratio < 1.0:
        keep = f"{crop_bottom_ratio:.3f}"
        offset = f"{1.0 - crop_bottom_ratio:.3f}"
        filters.append(f"crop=iw:ih*{keep}:0:ih*{offset}")
    if scale_width is not None:
        filters.append(f"scale=min(iw\\,{scale_width}):-2")
    vf_args = ["-vf", ",".join(filters)] if filters else []

    if backend == "ddagrab":
        return [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-filter_complex",
            f"ddagrab=output_idx={output_idx}:framerate=15",
            *vf_args,
            "-frames:v",
            "1",
            str(out_path),
        ]

    return [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "gdigrab",
        "-framerate",
        "15",
        "-i",
        "desktop",
        *vf_args,
        "-frames:v",
        "1",
        str(out_path),
    ]


async def capture_screen_png(
    output_idx: int = 0,
    scale_width: int | None = 1280,
    crop_bottom_ratio: float | None = None,
) -> Path | None:
    """Capture a single PNG screenshot to a temporary file; caller removes the file."""
    if not has_ffmpeg():
        return None

    with tempfile.NamedTemporaryFile(prefix="tether_scan_", suffix=".png", delete=False) as tmp:
        out_path = Path(tmp.name)

    for backend in ("ddagrab", "gdigrab"):
        args = _build_capture_args(backend, output_idx, out_path, scale_width, crop_bottom_ratio)
        proc: asyncio.subprocess.Process | None = None
        try:
            proc = await spawn_quiet_process(args)
            await asyncio.wait_for(proc.wait(), timeout=_CAPTURE_TIMEOUT_SECONDS)
            if proc.returncode == 0 and out_path.is_file() and out_path.stat().st_size > 100:
                return out_path
        except TimeoutError:
            if proc is not None:
                await terminate_process(proc, timeout=1.0)
            logger.debug("Screen capture timed out via %s", backend)
        except Exception as exc:
            logger.debug("Screen capture failed via %s: %s", backend, exc)

    out_path.unlink(missing_ok=True)
    return None
