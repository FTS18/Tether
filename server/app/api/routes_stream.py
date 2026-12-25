import asyncio
import contextlib
import logging
import uuid
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from fastapi.responses import StreamingResponse

from app.services.runtime import HostRuntime
from app.streaming.mjpeg_manager import iter_mjpeg_frames

logger = logging.getLogger(__name__)
router = APIRouter(tags=["stream"])


@router.get("/api/stream/status")
async def get_stream_status(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return runtime.stream_manager.status()


@router.get("/api/stream/mjpeg")
async def stream_mjpeg(request: Request) -> StreamingResponse:
    runtime: HostRuntime = request.app.state.runtime
    if not runtime.settings.stream_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Streaming is disabled on host.",
        )

    async def generator() -> AsyncIterator[bytes]:
        runtime.stream_manager.track_mjpeg_viewer(1)
        await runtime.notify_state_change(include_clients=False)
        try:
            async for frame in iter_mjpeg_frames(runtime.settings):
                if await request.is_disconnected():
                    break
                yield frame
        finally:
            runtime.stream_manager.track_mjpeg_viewer(-1)
            await runtime.notify_state_change(include_clients=False)

    return StreamingResponse(
        generator(),
        media_type="multipart/x-mixed-replace; boundary=tetherframe",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )


@router.websocket("/ws/stream")
async def ws_stream(websocket: WebSocket) -> None:
    runtime: HostRuntime = websocket.app.state.runtime
    await websocket.accept()
    viewer_id = uuid.uuid4().hex[:10]
    try:
        subscriber = await runtime.stream_manager.subscribe(viewer_id)
    except RuntimeError as exc:
        await websocket.send_json({"type": "stream_error", "message": str(exc)})
        await websocket.close(code=1013, reason="stream_unavailable")
        return

    await runtime.notify_state_change(include_clients=False)

    async def watch_disconnect() -> None:
        while True:
            event = await websocket.receive()
            if event.get("type") == "websocket.disconnect":
                return

    recv_task = asyncio.create_task(watch_disconnect())
    try:
        while True:
            get_task = asyncio.create_task(subscriber.queue.get())
            done, _ = await asyncio.wait(
                {get_task, recv_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            if recv_task in done:
                get_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await get_task
                break
            item = get_task.result()
            if item is None:
                break
            if isinstance(item, dict):
                await websocket.send_json(item)
            else:
                await websocket.send_bytes(item)
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("Stream WS closed: %s", exc)
    finally:
        recv_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await recv_task
        await runtime.stream_manager.unsubscribe(viewer_id)
        await runtime.notify_state_change(include_clients=False)
