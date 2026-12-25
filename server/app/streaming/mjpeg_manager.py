import contextlib
from collections.abc import AsyncIterator

from app.config import Settings
from app.streaming.pipelines import build_mjpeg_args, has_ffmpeg
from app.streaming.proc_utils import spawn_quiet_process, terminate_process

_SOI = b"\xff\xd8"
_EOI = b"\xff\xd9"
_BOUNDARY = b"--tetherframe\r\n"


async def iter_mjpeg_frames(settings: Settings) -> AsyncIterator[bytes]:
    if not settings.stream_enabled or not has_ffmpeg():
        return

    args = build_mjpeg_args(
        width=settings.stream_width,
        fps=settings.stream_fps,
        output_idx=settings.stream_output_index,
    )
    proc = await spawn_quiet_process(args)
    assert proc.stdout is not None
    buffer = bytearray()
    try:
        while True:
            chunk = await proc.stdout.read(32768)
            if not chunk:
                break
            buffer.extend(chunk)
            while True:
                start = buffer.find(_SOI)
                if start == -1:
                    buffer.clear()
                    break
                end = buffer.find(_EOI, start + 2)
                if end == -1:
                    if start > 0:
                        del buffer[:start]
                    break
                jpeg = bytes(buffer[start : end + 2])
                del buffer[: end + 2]
                header = (
                    _BOUNDARY
                    + b"Content-Type: image/jpeg\r\n"
                    + f"Content-Length: {len(jpeg)}\r\n\r\n".encode("ascii")
                )
                yield header + jpeg + b"\r\n"
    finally:
        with contextlib.suppress(Exception):
            await terminate_process(proc)
