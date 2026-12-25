import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.runtime import HostRuntime

logger = logging.getLogger(__name__)
router = APIRouter(tags=["ws-host"])


@router.websocket("/ws/host")
async def ws_host(websocket: WebSocket) -> None:
    runtime: HostRuntime = websocket.app.state.runtime
    await websocket.accept()
    await runtime.hub.register_host(websocket)
    try:
        await websocket.send_json(runtime.build_host_snapshot())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("Host WS closed unexpectedly: %s", exc)
    finally:
        await runtime.hub.unregister_host(websocket)
