import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable

from app.config import Settings
from app.services.auto_controls.frame_capture import capture_screen_png
from app.services.auto_controls.ocr_engine import analyze_image
from app.services.auto_controls.prompt_parser import extract_live_prompts

logger = logging.getLogger(__name__)


class HudPromptWatcher:
    """Low-frequency HUD crop OCR loop emitting transient button prompts."""

    def __init__(
        self,
        settings: Settings,
        on_prompts: Callable[[list[dict[str, str]]], Awaitable[None]],
        has_clients: Callable[[], bool],
    ) -> None:
        self._settings = settings
        self._on_prompts = on_prompts
        self._has_clients = has_clients
        self._enabled = settings.prompt_watcher_enabled
        self._task: asyncio.Task[None] | None = None
        self._stop = asyncio.Event()
        self._last_signature = ""

    @property
    def enabled(self) -> bool:
        return self._enabled

    def set_enabled(self, enabled: bool) -> None:
        self._enabled = enabled
        if enabled:
            self.start()
        else:
            self.stop_background()

    def start(self) -> None:
        if not self._enabled or not self._settings.ocr_enabled:
            return
        if self._task is not None and not self._task.done():
            return
        self._stop.clear()
        self._task = asyncio.create_task(self._loop(), name="hud-prompt-watcher")

    def stop_background(self) -> None:
        self._stop.set()
        if self._task is not None:
            self._task.cancel()
            self._task = None

    async def shutdown(self) -> None:
        self._stop.set()
        task = self._task
        self._task = None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    async def _loop(self) -> None:
        while not self._stop.is_set() and self._enabled:
            if self._has_clients():
                png = await capture_screen_png(
                    output_idx=self._settings.stream_output_index,
                    scale_width=960,
                    crop_bottom_ratio=0.42,
                )
                if png is not None:
                    try:
                        # Local Windows OCR only in the background loop to avoid API quota burn.
                        ocr = await analyze_image(png, self._settings, allow_vision=False)
                        prompts = extract_live_prompts(ocr.lines) if not ocr.error else []
                        signature = "|".join(f"{p['key']}:{p['label']}" for p in prompts)
                        if signature != self._last_signature:
                            self._last_signature = signature
                            await self._on_prompts(prompts)
                    except Exception as exc:
                        logger.debug("HUD prompt watcher pass failed: %s", exc)
                    finally:
                        png.unlink(missing_ok=True)
            try:
                await asyncio.wait_for(
                    self._stop.wait(),
                    timeout=self._settings.prompt_watcher_interval_seconds,
                )
            except TimeoutError:
                continue
