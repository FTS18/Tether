from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import ControllerType
from app.services.runtime import HostRuntime

router = APIRouter(prefix="/api/slots", tags=["slots"])


class UpdateSlotRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    profile_id: str | None = Field(alias="profileId", default=None)
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)
    follow_auto: bool | None = Field(alias="followAuto", default=None)
    color: str | None = Field(default=None, max_length=16)


class SwapSlotsRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    slot_a: int = Field(alias="slotA", ge=1, le=4)
    slot_b: int = Field(alias="slotB", ge=1, le=4)


@router.get("")
async def list_slots(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return {"slots": [slot.model_dump() for slot in runtime.slot_manager.snapshots()]}


@router.patch("/{slot}")
async def update_slot(slot: int, body: UpdateSlotRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    if body.profile_id is not None:
        runtime.profile_store.get_profile(body.profile_id)
    updated = runtime.slot_manager.configure_slot(
        slot=slot,
        profile_id=body.profile_id,
        controller_type=body.controller_type,
        follow_auto=body.follow_auto,
        color=body.color,
    )
    await runtime.notify_state_change(include_clients=True)
    return {"slot": updated.model_dump()}


@router.post("/swap")
async def swap_slots(body: SwapSlotsRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    slots = runtime.slot_manager.swap_slots(body.slot_a, body.slot_b)
    await runtime.notify_state_change(include_clients=True)
    return {"slots": [slot.model_dump() for slot in slots]}


@router.delete("/{slot}")
async def release_slot(slot: int, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    released = runtime.slot_manager.release_slot(slot)
    await runtime.notify_state_change(include_clients=False)
    return {"slot": released.model_dump()}
