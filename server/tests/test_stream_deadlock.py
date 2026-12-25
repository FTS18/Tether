import asyncio
from unittest.mock import patch

from app.config import Settings
from app.streaming.stream_manager import StreamManager


def test_unsubscribe_and_resubscribe_do_not_deadlock() -> None:
    async def scenario() -> None:
        manager = StreamManager(Settings(stream_enabled=True))
        # Avoid depending on host FFmpeg availability when mocking _run_capture_loop.
        manager._ffmpeg_ok = True
        entered = asyncio.Event()

        async def fake_pump() -> None:
            entered.set()
            try:
                await asyncio.sleep(60)
            except asyncio.CancelledError:
                async with manager._lock:
                    manager._process = None
                raise

        with patch.object(manager, "_run_capture_loop", side_effect=fake_pump):
            await asyncio.wait_for(manager.subscribe("v1"), timeout=1.0)
            await asyncio.wait_for(entered.wait(), timeout=1.0)
            await asyncio.wait_for(manager.unsubscribe("v1"), timeout=1.0)
            entered.clear()
            await asyncio.wait_for(manager.subscribe("v2"), timeout=1.0)
            await asyncio.wait_for(entered.wait(), timeout=1.0)
            await asyncio.wait_for(manager.unsubscribe("v2"), timeout=1.0)

    asyncio.run(scenario())
