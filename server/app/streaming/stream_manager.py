import asyncio
import contextlib
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings
from app.streaming.fmp4_parser import Fmp4BoxFramer, Mp4Fragment, extract_avc_codec_string
from app.streaming.pipelines import (
    StreamPipeline,
    build_candidate_pipelines,
    detect_available_encoders,
    has_ffmpeg,
)
from app.streaming.proc_utils import spawn_quiet_process, terminate_process

logger = logging.getLogger(__name__)

_SUBSCRIBER_QUEUE_SIZE = 24
_READ_CHUNK_BYTES = 65536


@dataclass
class StreamSubscriber:
    viewer_id: str
    queue: asyncio.Queue[bytes | dict[str, Any] | None] = field(
        default_factory=lambda: asyncio.Queue(maxsize=_SUBSCRIBER_QUEUE_SIZE)
    )
    needs_init: bool = True
    awaiting_keyframe: bool = True


class StreamManager:
    """Lazily spawns one shared FFmpeg fMP4 pipeline with live stats and config switching."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._width = settings.stream_width
        self._fps = settings.stream_fps
        self._bitrate_kbps = settings.stream_bitrate_kbps
        self._lock = asyncio.Lock()
        self._subscribers: dict[str, StreamSubscriber] = {}
        self._mjpeg_viewers = 0
        self._process: asyncio.subprocess.Process | None = None
        self._pump_task: asyncio.Task[None] | None = None
        self._active_pipeline: StreamPipeline | None = None
        self._init_segment: bytes | None = None
        self._codec = "avc1.42c01f"
        self._last_error: str | None = None
        self._ffmpeg_ok = has_ffmpeg()
        self._encoders = detect_available_encoders()
        self._window_start = time.monotonic()
        self._window_frames = 0
        self._window_bytes = 0
        self._actual_fps = 0.0
        self._actual_kbps = 0.0

    def track_mjpeg_viewer(self, delta: int) -> None:
        self._mjpeg_viewers = max(0, self._mjpeg_viewers + delta)

    def status(self) -> dict[str, Any]:
        fmp4_running = self._process is not None and self._process.returncode is None
        running = fmp4_running or self._mjpeg_viewers > 0
        pipeline = (
            self._active_pipeline.name
            if self._active_pipeline
            else ("ddagrab+mjpeg" if self._mjpeg_viewers > 0 else None)
        )
        return {
            "enabled": self._settings.stream_enabled,
            "available": self._settings.stream_enabled and self._ffmpeg_ok,
            "running": running,
            "viewers": len(self._subscribers) + self._mjpeg_viewers,
            "pipeline": pipeline,
            "codec": self._codec,
            "width": self._width,
            "fps": self._fps,
            "bitrateKbps": self._bitrate_kbps,
            "actualFps": round(self._actual_fps, 1),
            "actualKbps": round(self._actual_kbps, 1),
            "encoders": sorted(self._encoders),
            "lastError": self._last_error,
        }

    def _detach_stop_targets_locked(
        self,
    ) -> tuple[asyncio.Task[None] | None, asyncio.subprocess.Process | None]:
        task = self._pump_task
        proc = self._process
        self._pump_task = None
        self._process = None
        self._active_pipeline = None
        self._init_segment = None
        self._actual_fps = 0.0
        self._actual_kbps = 0.0
        return task, proc

    async def _finish_stop(
        self,
        task: asyncio.Task[None] | None,
        proc: asyncio.subprocess.Process | None,
    ) -> None:
        # Cancel and await outside self._lock so _run_single_pipeline's finally cannot deadlock.
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, TimeoutError):
                await asyncio.wait_for(task, timeout=4.0)
        if proc is not None:
            await terminate_process(proc)

    async def update_config(self, width: int, fps: int, bitrate_kbps: int) -> dict[str, Any]:
        task_to_stop: asyncio.Task[None] | None = None
        proc_to_stop: asyncio.subprocess.Process | None = None
        restart_after = False
        async with self._lock:
            changed = (
                width != self._width
                or fps != self._fps
                or bitrate_kbps != self._bitrate_kbps
            )
            self._width = width
            self._fps = fps
            self._bitrate_kbps = bitrate_kbps
            if changed and self._subscribers:
                task_to_stop, proc_to_stop = self._detach_stop_targets_locked()
                restart_after = True

        if task_to_stop is not None or proc_to_stop is not None:
            await self._finish_stop(task_to_stop, proc_to_stop)
        if restart_after:
            async with self._lock:
                if self._subscribers:
                    self._ensure_started_locked()
        return self.status()

    def _init_meta(self) -> dict[str, Any]:
        return {
            "type": "stream_init",
            "mime": f'video/mp4; codecs="{self._codec}"',
            "codec": self._codec,
            "width": self._width,
            "fps": self._fps,
            "bitrateKbps": self._bitrate_kbps,
            "pipeline": self._active_pipeline.name if self._active_pipeline else "unknown",
        }

    async def subscribe(self, viewer_id: str) -> StreamSubscriber:
        async with self._lock:
            if not self._settings.stream_enabled:
                raise RuntimeError("Screen streaming is disabled in host settings.")
            if not self._ffmpeg_ok:
                raise RuntimeError("FFmpeg is not installed on the host machine.")
            if len(self._subscribers) >= self._settings.stream_max_viewers:
                raise RuntimeError("Maximum concurrent stream viewers reached.")

            sub = StreamSubscriber(viewer_id=viewer_id)
            self._subscribers[viewer_id] = sub
            if self._init_segment is not None:
                self._enqueue_init(sub)
            self._ensure_started_locked()
            return sub

    async def unsubscribe(self, viewer_id: str) -> None:
        task_to_stop: asyncio.Task[None] | None = None
        proc_to_stop: asyncio.subprocess.Process | None = None
        async with self._lock:
            self._subscribers.pop(viewer_id, None)
            if not self._subscribers:
                task_to_stop, proc_to_stop = self._detach_stop_targets_locked()
        if task_to_stop is not None or proc_to_stop is not None:
            await self._finish_stop(task_to_stop, proc_to_stop)

    def _enqueue_init(self, sub: StreamSubscriber) -> None:
        if self._init_segment is None or not sub.needs_init:
            return
        with contextlib.suppress(asyncio.QueueFull):
            sub.queue.put_nowait(self._init_meta())
            sub.queue.put_nowait(self._init_segment)
            sub.needs_init = False

    def _record_stats(self, fragments: list[Mp4Fragment]) -> None:
        self._window_frames += len(fragments)
        self._window_bytes += sum(len(f.data) for f in fragments)
        now = time.monotonic()
        elapsed = now - self._window_start
        if elapsed < 1.0:
            return
        self._actual_fps = self._window_frames / elapsed
        self._actual_kbps = (self._window_bytes * 8.0 / 1000.0) / elapsed
        self._window_start = now
        self._window_frames = 0
        self._window_bytes = 0
        stats_msg = {
            "type": "stream_stats",
            "fps": round(self._actual_fps, 1),
            "kbps": round(self._actual_kbps, 1),
            "pipeline": self._active_pipeline.name if self._active_pipeline else "unknown",
        }
        for sub in self._subscribers.values():
            with contextlib.suppress(asyncio.QueueFull):
                sub.queue.put_nowait(stats_msg)

    def _broadcast_fragment(self, fragment: Mp4Fragment) -> None:
        for sub in list(self._subscribers.values()):
            if sub.needs_init:
                continue
            if sub.awaiting_keyframe:
                if not fragment.is_keyframe:
                    continue
                sub.awaiting_keyframe = False
            try:
                sub.queue.put_nowait(fragment.data)
            except asyncio.QueueFull:
                while not sub.queue.empty():
                    with contextlib.suppress(asyncio.QueueEmpty):
                        sub.queue.get_nowait()
                sub.awaiting_keyframe = True

    def _ensure_started_locked(self) -> None:
        if self._pump_task is not None and not self._pump_task.done():
            return
        self._init_segment = None
        self._last_error = None
        self._window_start = time.monotonic()
        self._window_frames = 0
        self._window_bytes = 0
        self._pump_task = asyncio.create_task(self._run_capture_loop(), name="stream-pump")

    async def _run_capture_loop(self) -> None:
        candidates = build_candidate_pipelines(
            mode=self._settings.stream_encoder,
            width=self._width,
            fps=self._fps,
            bitrate_kbps=self._bitrate_kbps,
            output_idx=self._settings.stream_output_index,
        )
        for pipeline in candidates:
            if pipeline.encoder not in self._encoders:
                continue
            if await self._run_single_pipeline(pipeline):
                return
            async with self._lock:
                if not self._subscribers:
                    return

        self._last_error = "No working FFmpeg capture pipeline could be started."
        logger.error(self._last_error)
        async with self._lock:
            for sub in self._subscribers.values():
                with contextlib.suppress(asyncio.QueueFull):
                    sub.queue.put_nowait({"type": "stream_error", "message": self._last_error})
                with contextlib.suppress(asyncio.QueueFull):
                    sub.queue.put_nowait(None)

    async def _run_single_pipeline(self, pipeline: StreamPipeline) -> bool:
        framer = Fmp4BoxFramer()
        received_any = False
        try:
            proc = await spawn_quiet_process(pipeline.args)
        except Exception as exc:
            self._last_error = f"Failed to start {pipeline.name}: {exc}"
            logger.warning(self._last_error)
            return False

        async with self._lock:
            if self._pump_task is not asyncio.current_task() or not self._subscribers:
                stale_task = True
            else:
                stale_task = False
                self._process = proc
                self._active_pipeline = pipeline
        if stale_task:
            await terminate_process(proc)
            return True

        logger.info("Stream pipeline started: %s (%dw@%d)", pipeline.name, self._width, self._fps)
        assert proc.stdout is not None
        try:
            while True:
                chunk = await proc.stdout.read(_READ_CHUNK_BYTES)
                if not chunk:
                    break
                new_init, fragments = framer.feed(chunk)
                if new_init is not None:
                    received_any = True
                    async with self._lock:
                        self._init_segment = new_init
                        self._codec = extract_avc_codec_string(new_init)
                        for sub in self._subscribers.values():
                            sub.needs_init = True
                            sub.awaiting_keyframe = True
                            self._enqueue_init(sub)
                if fragments:
                    async with self._lock:
                        for frag in fragments:
                            self._broadcast_fragment(frag)
                        self._record_stats(fragments)
        except asyncio.CancelledError:
            raise
        finally:
            await terminate_process(proc)
            async with self._lock:
                if self._process is proc:
                    self._process = None
                    self._active_pipeline = None
                    self._actual_fps = 0.0
                    self._actual_kbps = 0.0
        return received_any

    async def shutdown(self) -> None:
        async with self._lock:
            for sub in self._subscribers.values():
                with contextlib.suppress(asyncio.QueueFull):
                    sub.queue.put_nowait(None)
            self._subscribers.clear()
            task_to_stop, proc_to_stop = self._detach_stop_targets_locked()
        await self._finish_stop(task_to_stop, proc_to_stop)
