import asyncio
import contextlib
import logging
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services.input_bridge import (
    HotkeyName,
    MouseButton,
    click_mouse,
    move_mouse,
    scroll_mouse,
    trigger_hotkey,
)
from app.services.runtime import HostRuntime

logger = logging.getLogger(__name__)
router = APIRouter(tags=["extras"])

QualityPreset = Literal["720p30", "720p60", "1080p30", "1080p60"]
_PRESET_MAP: dict[QualityPreset, tuple[int, int, int]] = {
    "720p30": (1280, 30, 3500),
    "720p60": (1280, 60, 5500),
    "1080p30": (1920, 30, 6000),
    "1080p60": (1920, 60, 9000),
}


class StreamConfigRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    preset: QualityPreset | None = None
    width: int | None = Field(default=None, ge=640, le=1920)
    fps: int | None = Field(default=None, ge=15, le=60)
    bitrate_kbps: int | None = Field(alias="bitrateKbps", default=None, ge=800, le=16000)


class ReserveP1Request(BaseModel):
    enabled: bool


class PinConfigRequest(BaseModel):
    pin: str = Field(default="", max_length=12)


class MouseMoveMessage(BaseModel):
    type: Literal["move"]
    dx: int = Field(ge=-400, le=400)
    dy: int = Field(ge=-400, le=400)


class MouseClickMessage(BaseModel):
    type: Literal["click"]
    button: MouseButton = "left"


class MouseScrollMessage(BaseModel):
    type: Literal["scroll"]
    delta: int = Field(ge=-600, le=600)


class HotkeyMessage(BaseModel):
    type: Literal["hotkey"]
    key: HotkeyName


@router.post("/api/stream/config")
async def update_stream_config(body: StreamConfigRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    if body.preset is not None:
        width, fps, bitrate = _PRESET_MAP[body.preset]
    else:
        width = body.width or runtime.settings.stream_width
        fps = body.fps or runtime.settings.stream_fps
        bitrate = body.bitrate_kbps or runtime.settings.stream_bitrate_kbps
    status = await runtime.stream_manager.update_config(width=width, fps=fps, bitrate_kbps=bitrate)
    await runtime.notify_state_change(include_clients=False)
    return {"stream": status}


@router.post("/api/slots/reserve-p1")
async def reserve_p1(body: ReserveP1Request, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    slots = runtime.slot_manager.set_reserve_p1(body.enabled)
    await runtime.notify_state_change(include_clients=True)
    return {"reserved": body.enabled, "slots": [slot.model_dump() for slot in slots]}


@router.post("/api/security/pin")
async def configure_pin(body: PinConfigRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    runtime.set_join_pin(body.pin)
    await runtime.notify_state_change(include_clients=False)
    return {"pinEnabled": bool(runtime.join_pin)}


@router.get("/api/audio/status")
async def get_audio_status(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return runtime.audio_manager.status()


@router.websocket("/ws/audio")
async def ws_audio(websocket: WebSocket) -> None:
    runtime: HostRuntime = websocket.app.state.runtime
    await websocket.accept()
    viewer_id = uuid.uuid4().hex[:10]
    try:
        queue = await runtime.audio_manager.subscribe(viewer_id)
    except RuntimeError as exc:
        await websocket.send_json({"type": "audio_error", "message": str(exc)})
        await websocket.close(code=1013, reason="audio_unavailable")
        return

    await websocket.send_json({"type": "audio_init", "sampleRate": 24000, "channels": 2})
    await runtime.notify_state_change(include_clients=False)

    async def watch_disconnect() -> None:
        while True:
            event = await websocket.receive()
            if event.get("type") == "websocket.disconnect":
                return

    recv_task = asyncio.create_task(watch_disconnect())
    try:
        while True:
            get_task = asyncio.create_task(queue.get())
            done, _ = await asyncio.wait({get_task, recv_task}, return_when=asyncio.FIRST_COMPLETED)
            if recv_task in done:
                get_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await get_task
                break
            chunk = get_task.result()
            if chunk is None:
                break
            await websocket.send_bytes(chunk)
    except WebSocketDisconnect:
        pass
    finally:
        recv_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await recv_task
        await runtime.audio_manager.unsubscribe(viewer_id)
        await runtime.notify_state_change(include_clients=False)


@router.websocket("/ws/input")
async def ws_input(websocket: WebSocket) -> None:
    runtime: HostRuntime = websocket.app.state.runtime
    pin = websocket.query_params.get("pin")
    if not runtime.verify_pin(pin):
        await websocket.close(code=4003, reason="pin_required")
        return
    await websocket.accept()
    try:
        while True:
            raw: Any = await websocket.receive_json()
            if not isinstance(raw, dict):
                continue
            msg_type = raw.get("type")
            try:
                if msg_type == "move":
                    move_msg = MouseMoveMessage.model_validate(raw)
                    move_mouse(move_msg.dx, move_msg.dy)
                elif msg_type == "click":
                    click_msg = MouseClickMessage.model_validate(raw)
                    click_mouse(click_msg.button)
                elif msg_type == "scroll":
                    scroll_msg = MouseScrollMessage.model_validate(raw)
                    scroll_mouse(scroll_msg.delta)
                elif msg_type == "hotkey":
                    hotkey_msg = HotkeyMessage.model_validate(raw)
                    trigger_hotkey(hotkey_msg.key)
            except ValidationError:
                continue
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("Trackpad WS closed: %s", exc)
