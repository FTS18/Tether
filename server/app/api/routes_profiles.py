from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import ControllerType
from app.domain.profiles import CreateBindingRequest
from app.services.runtime import HostRuntime

router = APIRouter(prefix="/api", tags=["profiles"])


class OverrideActiveProfileRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    auto_mode: bool = Field(alias="autoMode")
    profile_id: str | None = Field(alias="profileId", default=None)
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)


@router.get("/profiles")
async def list_profiles(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return {
        "profiles": [p.model_dump(by_alias=True) for p in runtime.profile_store.list_profiles()],
        "bindings": [b.model_dump(by_alias=True) for b in runtime.profile_store.list_bindings()],
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }


@router.post("/profiles/active")
async def set_active_profile(
    body: OverrideActiveProfileRequest,
    request: Request,
) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    if not body.auto_mode and body.profile_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="profileId is required when autoMode is false.",
        )

    runtime.auto_mode = body.auto_mode
    runtime.manual_profile_id = None if body.auto_mode else body.profile_id
    runtime.manual_controller_type = None if body.auto_mode else body.controller_type
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {"active": runtime.active_resolved.model_dump(by_alias=True)}


@router.post("/bindings", status_code=status.HTTP_201_CREATED)
async def create_binding(body: CreateBindingRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    binding = runtime.profile_store.upsert_binding(body)
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {"binding": binding.model_dump(by_alias=True)}


@router.delete("/bindings/{binding_id}")
async def delete_binding(binding_id: str, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    removed = runtime.profile_store.delete_binding(binding_id)
    if not removed:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Binding '{binding_id}' not found.",
        )
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {"deleted": True, "id": binding_id}
