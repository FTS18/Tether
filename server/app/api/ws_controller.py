import contextlib
import logging
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.core.errors import TetherError
from app.core.logging import new_trace_id, trace_id_var
from app.domain.protocol import CLIENT_MESSAGE_ADAPTER, JoinMessage
from app.services.runtime import HostRuntime

logger = logging.getLogger(__name__)
router = APIRouter(tags=["ws-controller"])


async def _send_error(ws: WebSocket, code: str, message: str) -> None:
    await ws.send_json({"type": "error", "code": code, "message": message})


async def _handle_join(
    runtime: HostRuntime,
    ws: WebSocket,
    msg: JoinMessage,
) -> tuple[int, str] | None:
    if not runtime.verify_pin(msg.pin):
        await _send_error(ws, "pin_required", "Enter the room PIN shown on Host Dashboard.")
        return None

    active = runtime.active_resolved
    profile = active.profile
    follow_auto = msg.profile_id is None
    if msg.profile_id is not None:
        profile = runtime.profile_store.get_profile(msg.profile_id)
    controller_type = msg.controller_type or (
        active.controller_type if follow_auto else profile.controller_type
    )

    slot = runtime.slot_manager.claim_slot(
        client_id=msg.client_id,
        label=msg.label,
        default_profile_id=profile.id,
        default_controller_type=controller_type,
        preferred_slot=msg.preferred_slot,
        follow_auto=follow_auto,
    )
    previous_ws = await runtime.hub.register_client(msg.client_id, ws)
    if previous_ws is not None and previous_ws is not ws:
        with contextlib.suppress(Exception):
            await previous_ws.close(code=4001, reason="replaced_by_new_connection")

    resolved_profile = runtime.profile_store.get_profile(slot.profile_id)
    use_active = slot.profile_id == active.profile.id
    hints = active.button_hints if use_active else resolved_profile.button_hints
    tips = active.tips if use_active else resolved_profile.tips
    combos = active.combos if use_active else resolved_profile.combos
    await ws.send_json(
        {
            "type": "joined",
            "buildId": runtime.compute_build_id(),
            "slot": slot.slot,
            "color": slot.color,
            "clientId": msg.client_id,
            "controllerType": slot.controller_type,
            "driverKind": slot.driver_kind,
            "profile": resolved_profile.model_dump(by_alias=True),
            "buttonHints": hints.model_dump(by_alias=True),
            "tips": tips,
            "combos": [c.model_dump(by_alias=True) for c in combos],
            "activeGame": {
                "processName": active.process_name,
                "windowTitle": active.window_title,
            },
            "autoMeta": runtime.build_auto_meta(use_active=use_active),
            "followAuto": follow_auto,
        }
    )
    await runtime.notify_state_change(include_clients=False)
    return slot.slot, msg.client_id


@router.websocket("/ws/controller")
async def ws_controller(websocket: WebSocket) -> None:
    trace_token = trace_id_var.set(new_trace_id())
    runtime: HostRuntime = websocket.app.state.runtime
    await websocket.accept()

    slot_num: int | None = None
    client_id: str | None = None

    try:
        while True:
            raw: Any = await websocket.receive_json()
            try:
                msg = CLIENT_MESSAGE_ADAPTER.validate_python(raw)
            except ValidationError as exc:
                await _send_error(websocket, "invalid_payload", exc.errors()[0]["msg"])
                continue

            try:
                if msg.type == "join":
                    joined_pair = await _handle_join(runtime, websocket, msg)
                    if joined_pair is not None:
                        slot_num, client_id = joined_pair
                    continue

                if slot_num is None or client_id is None:
                    await _send_error(websocket, "not_joined", "Send a join message first.")
                    continue

                if msg.type == "ping":
                    runtime.slot_manager.touch(slot_num, client_id)
                    await websocket.send_json({"type": "pong", "ts": msg.ts})
                elif msg.type == "input":
                    current_slot = runtime.slot_manager.get_slot_for_client(client_id)
                    if current_slot is None:
                        await _send_error(websocket, "slot_released", "Slot was released by host.")
                        await websocket.close(code=4002, reason="slot_released")
                        return
                    slot_num = current_slot
                    runtime.slot_manager.apply_input(slot_num, client_id, msg.seq, msg.state)
                elif msg.type == "set_preferences":
                    if msg.profile_id is not None:
                        runtime.profile_store.get_profile(msg.profile_id)
                    updated = runtime.slot_manager.configure_slot(
                        slot=slot_num,
                        profile_id=msg.profile_id,
                        controller_type=msg.controller_type,
                        follow_auto=msg.follow_auto,
                    )
                    profile = runtime.profile_store.get_profile(updated.profile_id)
                    active_now = runtime.active_resolved
                    use_active = updated.profile_id == active_now.profile.id
                    hints = active_now.button_hints if use_active else profile.button_hints
                    tips = active_now.tips if use_active else profile.tips
                    combos = active_now.combos if use_active else profile.combos
                    await websocket.send_json(
                        {
                            "type": "profile_sync",
                            "buildId": runtime.compute_build_id(),
                            "slot": updated.slot,
                            "color": updated.color,
                            "controllerType": updated.controller_type,
                            "profile": profile.model_dump(by_alias=True),
                            "buttonHints": hints.model_dump(by_alias=True),
                            "tips": tips,
                            "combos": [c.model_dump(by_alias=True) for c in combos],
                            "activeGame": {
                                "processName": active_now.process_name,
                                "windowTitle": active_now.window_title,
                            },
                            "autoMeta": runtime.build_auto_meta(use_active=use_active),
                        }
                    )
                    await runtime.notify_state_change(include_clients=False)
            except TetherError as exc:
                await _send_error(websocket, exc.code, exc.message)
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("Controller WS terminated: %s", exc)
    finally:
        if slot_num is not None and client_id is not None:
            await runtime.hub.unregister_client(client_id, websocket)
            current_slot = runtime.slot_manager.get_slot_for_client(client_id)
            if current_slot is not None:
                runtime.slot_manager.mark_disconnected(current_slot, client_id)
            await runtime.notify_state_change(include_clients=False)
        trace_id_var.reset(trace_token)
