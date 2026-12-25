import asyncio
import contextlib
import logging
import struct
import threading
from typing import Any

logger = logging.getLogger(__name__)

_TARGET_SAMPLE_RATE = 24000
_CHUNK_FRAMES = 960  # 20ms at 48kHz -> 480 stereo frames at 24kHz
_AUDIO_QUEUE_MAX = 16


def _downsample_int16_stereo(raw: bytes, factor: int) -> bytes:
    if factor <= 1:
        return raw
    sample_count = len(raw) // 2
    if sample_count < factor * 2:
        return b""
    samples = struct.unpack(f"<{sample_count}h", raw)
    out: list[int] = []
    stride = factor * 2
    for idx in range(0, sample_count - stride + 1, stride):
        left = 0
        right = 0
        for step in range(factor):
            left += samples[idx + step * 2]
            right += samples[idx + step * 2 + 1]
        out.append(left // factor)
        out.append(right // factor)
    return struct.pack(f"<{len(out)}h", *out)


class AudioLoopbackManager:
    """Streams Windows WASAPI loopback audio lazily as 24kHz stereo Int16 PCM."""

    def __init__(self, enabled: bool) -> None:
        self._enabled = enabled
        self._lock = asyncio.Lock()
        self._subscribers: dict[str, asyncio.Queue[bytes | None]] = {}
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._device_name: str | None = None
        self._last_error: str | None = None
        self._available = self._probe_available()

    def _probe_available(self) -> bool:
        if not self._enabled:
            return False
        try:
            import pyaudiowpatch as pa

            with pa.PyAudio() as audio:
                dev = audio.get_default_wasapi_loopback()
                self._device_name = str(dev.get("name", "Default Loopback"))
            return True
        except Exception as exc:
            self._last_error = f"Audio loopback unavailable: {exc}"
            return False

    def status(self) -> dict[str, Any]:
        return {
            "enabled": self._enabled,
            "available": self._available,
            "running": self._thread is not None and self._thread.is_alive(),
            "listeners": len(self._subscribers),
            "sampleRate": _TARGET_SAMPLE_RATE,
            "channels": 2,
            "device": self._device_name,
            "lastError": self._last_error,
        }

    async def subscribe(self, viewer_id: str) -> asyncio.Queue[bytes | None]:
        async with self._lock:
            if not self._enabled or not self._available:
                raise RuntimeError(self._last_error or "Audio loopback is unavailable.")
            queue: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=_AUDIO_QUEUE_MAX)
            self._subscribers[viewer_id] = queue
            if self._thread is None or not self._thread.is_alive():
                self._loop = asyncio.get_running_loop()
                self._stop_event.clear()
                self._thread = threading.Thread(
                    target=self._capture_worker,
                    name="wasapi-loopback",
                    daemon=True,
                )
                self._thread.start()
            return queue

    async def unsubscribe(self, viewer_id: str) -> None:
        async with self._lock:
            self._subscribers.pop(viewer_id, None)
            if not self._subscribers:
                self._stop_capture_locked()

    def _stop_capture_locked(self) -> None:
        self._stop_event.set()
        self._thread = None

    def _dispatch_pcm(self, payload: bytes) -> None:
        for queue in list(self._subscribers.values()):
            if queue.full():
                with contextlib.suppress(asyncio.QueueEmpty):
                    queue.get_nowait()
            with contextlib.suppress(asyncio.QueueFull):
                queue.put_nowait(payload)

    def _capture_worker(self) -> None:
        try:
            import pyaudiowpatch as pa

            with pa.PyAudio() as audio:
                dev = audio.get_default_wasapi_loopback()
                rate = int(dev["defaultSampleRate"])
                channels = max(1, min(2, int(dev["maxInputChannels"])))
                factor = max(1, round(rate / _TARGET_SAMPLE_RATE)) if channels == 2 else 1
                self._device_name = str(dev.get("name", "Default Loopback"))

                stream = audio.open(
                    format=pa.paInt16,
                    channels=channels,
                    rate=rate,
                    frames_per_buffer=_CHUNK_FRAMES,
                    input=True,
                    input_device_index=int(dev["index"]),
                )
                try:
                    logger.info(
                        "Audio loopback started: %s (%dHz %dch)",
                        self._device_name,
                        rate,
                        channels,
                    )
                    while not self._stop_event.is_set():
                        raw = stream.read(_CHUNK_FRAMES, exception_on_overflow=False)
                        pcm = _downsample_int16_stereo(raw, factor) if channels == 2 else raw
                        if not pcm or self._loop is None or self._loop.is_closed():
                            continue
                        self._loop.call_soon_threadsafe(self._dispatch_pcm, pcm)
                finally:
                    stream.stop_stream()
                    stream.close()
        except Exception as exc:
            self._last_error = f"Audio capture error: {exc}"
            logger.warning(self._last_error)

    async def shutdown(self) -> None:
        async with self._lock:
            for queue in self._subscribers.values():
                with contextlib.suppress(asyncio.QueueFull):
                    queue.put_nowait(None)
            self._subscribers.clear()
            self._stop_capture_locked()
