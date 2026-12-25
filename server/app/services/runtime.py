import asyncio
import hashlib
import logging
import time
from typing import Any

from app.config import Settings
from app.core.network import discover_lan_ipv4
from app.domain.models import ControlContext, ControllerType, ForegroundWindowInfo
from app.domain.profiles import ResolvedProfile
from app.drivers.factory import GamepadDriverFactory
from app.services.auto_controls.lookup_cache import AutoLookupCache
from app.services.auto_controls.prompt_watcher import HudPromptWatcher
from app.services.host_hub import BroadcastHub
from app.services.profile_resolver import ProfileResolver
from app.services.profile_store import ProfileStore
from app.services.slot_manager import SlotManager
from app.services.window_watcher import read_foreground_window
from app.streaming.audio_manager import AudioLoopbackManager
from app.streaming.stream_manager import StreamManager

logger = logging.getLogger(__name__)


class HostRuntime:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.driver_factory = GamepadDriverFactory(settings.driver_mode)
        self.profile_store = ProfileStore(settings.data_dir)
        self.lookup_cache = AutoLookupCache(settings.data_dir, settings.auto_lookup_timeout_seconds)
        self.profile_resolver = ProfileResolver(self.profile_store, self.lookup_cache)
        self.slot_manager = SlotManager(
            driver_factory=self.driver_factory,
            max_players=settings.max_players,
            heartbeat_timeout_seconds=settings.heartbeat_timeout_seconds,
        )
        self.stream_manager = StreamManager(settings)
        self.audio_manager = AudioLoopbackManager(settings.audio_enabled)
        self.hub = BroadcastHub()
        self.prompt_watcher = HudPromptWatcher(
            settings=settings,
            on_prompts=self._broadcast_prompt_pulse,
            has_clients=self.hub.has_clients,
        )
        self.lan_ips: list[str] = discover_lan_ipv4(settings.port)
        self.join_pin: str = settings.join_pin.strip()
        self.auto_mode = True
        self.context_mode: ControlContext = "gameplay"
        self.manual_profile_id: str | None = None
        self.manual_controller_type: ControllerType | None = None
        self._last_window = ForegroundWindowInfo()
        self.active_resolved: ResolvedProfile = self.profile_resolver.resolve(self._last_window)
        self._tasks: list[asyncio.Task[None]] = []
        self._lookup_tasks: set[asyncio.Task[None]] = set()
        self._stop_event = asyncio.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._last_rumble_sent: dict[str, float] = {}

    async def _broadcast_prompt_pulse(self, prompts: list[dict[str, str]]) -> None:
        await self.hub.broadcast_clients({"type": "prompt_pulse", "prompts": prompts})

    def build_auto_meta(self, use_active: bool) -> dict[str, Any]:
        active = self.active_resolved
        if use_active:
            return {
                "source": active.source,
                "sourceLabel": active.source_label,
                "confidence": round(active.confidence, 2),
                "contextMode": self.context_mode,
                "pendingMacros": [m.model_dump(by_alias=True) for m in active.pending_macros],
                "watcherEnabled": self.prompt_watcher.enabled,
            }
        return {
            "source": "manual",
            "sourceLabel": "Manual",
            "confidence": 1.0,
            "contextMode": self.context_mode,
            "pendingMacros": [],
            "watcherEnabled": self.prompt_watcher.enabled,
        }

    def compute_build_id(self) -> str:
        index_path = self.settings.static_dir / "index.html"
        if not index_path.is_file():
            return "dev"
        stat = index_path.stat()
        raw = f"{stat.st_mtime_ns}:{stat.st_size}".encode("ascii")
        return hashlib.sha256(raw).hexdigest()[:10]

    def _on_seat_rumble(self, client_id: str, large: float, small: float) -> None:
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        now = time.monotonic()
        last = self._last_rumble_sent.get(client_id, 0.0)
        if large == 0.0 and small == 0.0:
            self._last_rumble_sent[client_id] = now
            return
        if now - last < 0.08:
            return
        self._last_rumble_sent[client_id] = now
        def _dispatch() -> None:
            if self._stop_event.is_set():
                return
            asyncio.create_task(
                self.hub.send_to_client(
                    client_id,
                    {"type": "rumble", "large": round(large, 3), "small": round(small, 3)},
                )
            )

        loop.call_soon_threadsafe(_dispatch)

    def set_join_pin(self, pin: str) -> None:
        self.join_pin = pin.strip()[:12]

    def verify_pin(self, pin: str | None) -> bool:
        if not self.join_pin:
            return True
        return (pin or "").strip() == self.join_pin

    def build_host_snapshot(self) -> dict[str, Any]:
        primary_ip = self.lan_ips[0]
        scheme = "https" if self.settings.tls_enabled else "http"
        return {
            "type": "host_state",
            "buildId": self.compute_build_id(),
            "port": self.settings.port,
            "scheme": scheme,
            "lanIps": self.lan_ips,
            "pairUrl": f"{scheme}://{primary_ip}:{self.settings.port}/play",
            "pinEnabled": bool(self.join_pin),
            "driver": self.driver_factory.status.model_dump(),
            "stream": self.stream_manager.status(),
            "audio": self.audio_manager.status(),
            "activeProfile": self.active_resolved.model_dump(by_alias=True),
            "slots": [slot.model_dump() for slot in self.slot_manager.snapshots()],
            "profiles": [p.model_dump(by_alias=True) for p in self.profile_store.list_profiles()],
            "bindings": [b.model_dump(by_alias=True) for b in self.profile_store.list_bindings()],
        }

    def resolve_and_apply_profile(self, window: ForegroundWindowInfo | None = None) -> bool:
        target_window = window if window is not None else self._last_window
        self._last_window = target_window
        next_resolved = self.profile_resolver.resolve(
            target_window,
            manual_profile_id=None if self.auto_mode else self.manual_profile_id,
            manual_controller_type=None if self.auto_mode else self.manual_controller_type,
            context_mode=self.context_mode,
        )
        changed = next_resolved.model_dump() != self.active_resolved.model_dump()
        self.active_resolved = next_resolved
        slots_changed = self.slot_manager.sync_auto_profile(
            profile_id=next_resolved.profile.id,
            controller_type=next_resolved.controller_type,
        )
        return changed or slots_changed

    async def notify_state_change(self, include_clients: bool = False) -> None:
        await self.hub.broadcast_hosts(self.build_host_snapshot())
        if include_clients:
            for slot in self.slot_manager.snapshots():
                if slot.client_id is None:
                    continue
                profile = self.profile_store.get_profile(slot.profile_id)
                use_resolved = (
                    slot.profile_id == self.active_resolved.profile.id
                )
                hints = (
                    self.active_resolved.button_hints
                    if use_resolved
                    else profile.button_hints
                )
                tips = (
                    self.active_resolved.tips
                    if use_resolved
                    else profile.tips
                )
                combos = (
                    self.active_resolved.combos
                    if use_resolved
                    else profile.combos
                )
                await self.hub.send_to_client(
                    slot.client_id,
                    {
                        "type": "profile_sync",
                        "buildId": self.compute_build_id(),
                        "slot": slot.slot,
                        "color": slot.color,
                        "controllerType": slot.controller_type,
                        "profile": profile.model_dump(by_alias=True),
                        "buttonHints": hints.model_dump(by_alias=True),
                        "tips": tips,
                        "combos": [c.model_dump(by_alias=True) for c in combos],
                        "activeGame": {
                            "processName": self.active_resolved.process_name,
                            "windowTitle": self.active_resolved.window_title,
                        },
                        "autoMeta": self.build_auto_meta(use_active=use_resolved),
                    },
                )

    def _schedule_background_lookup(self, window: ForegroundWindowInfo) -> None:
        if not self.settings.auto_lookup_enabled:
            return
        if not self.lookup_cache.should_lookup(window.process_name):
            return
        task_name = f"lookup:{window.process_name.lower()}"
        if any(t.get_name() == task_name and not t.done() for t in self._lookup_tasks):
            return

        async def _run() -> None:
            entry = await self.lookup_cache.lookup_game(window.process_name, window.window_title)
            if entry is not None and entry.found and self.resolve_and_apply_profile():
                await self.notify_state_change(include_clients=True)

        task = asyncio.create_task(_run(), name=task_name)
        self._lookup_tasks.add(task)
        task.add_done_callback(self._lookup_tasks.discard)

    async def _watch_foreground_loop(self) -> None:
        interval = self.settings.window_poll_interval_seconds
        while not self._stop_event.is_set():
            try:
                window = await asyncio.to_thread(read_foreground_window)
                if self.resolve_and_apply_profile(window):
                    await self.notify_state_change(include_clients=True)
                self._schedule_background_lookup(window)
            except Exception as exc:
                logger.warning("Window watcher iteration failed: %s", exc)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=interval)
            except TimeoutError:
                continue

    async def _reap_expired_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                expired = self.slot_manager.sweep_expired()
                if expired:
                    logger.info("Released expired slots: %s", expired)
                    await self.notify_state_change(include_clients=False)
            except Exception as exc:
                logger.warning("Heartbeat sweep failed: %s", exc)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=2.0)
            except TimeoutError:
                continue

    def start_background_tasks(self) -> None:
        self._stop_event.clear()
        self._loop = asyncio.get_running_loop()
        self.slot_manager.set_rumble_handler(self._on_seat_rumble)
        self._tasks = [
            asyncio.create_task(self._watch_foreground_loop(), name="window-watcher"),
            asyncio.create_task(self._reap_expired_loop(), name="slot-reaper"),
        ]
        self.prompt_watcher.start()

    async def stop(self) -> None:
        self._stop_event.set()
        await self.prompt_watcher.shutdown()
        for task in [*self._tasks, *self._lookup_tasks]:
            task.cancel()
        pending = [*self._tasks, *self._lookup_tasks]
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
        self._tasks.clear()
        self._lookup_tasks.clear()
        await self.audio_manager.shutdown()
        await self.stream_manager.shutdown()
        self.slot_manager.shutdown()
