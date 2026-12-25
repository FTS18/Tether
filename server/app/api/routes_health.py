from typing import Any

from fastapi import APIRouter, Request

from app.services.runtime import HostRuntime

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def get_health(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return {
        "status": "ok",
        "buildId": runtime.compute_build_id(),
        "driver": runtime.driver_factory.status.model_dump(),
        "maxPlayers": runtime.settings.max_players,
        "connectedSlots": sum(
            1 for slot in runtime.slot_manager.snapshots() if slot.status == "connected"
        ),
    }


@router.get("/host/state")
async def get_host_state(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return runtime.build_host_snapshot()
