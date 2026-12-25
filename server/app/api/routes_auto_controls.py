import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import ControlContext
from app.domain.profiles import ButtonHints, CreateBindingRequest, GameBinding, merge_hints
from app.services.auto_controls.frame_capture import capture_screen_png
from app.services.auto_controls.ocr_engine import analyze_image, describe_ocr_provider
from app.services.auto_controls.prompt_parser import (
    parse_controls_from_lines,
    parse_controls_from_structured,
)
from app.services.runtime import HostRuntime

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auto-controls", tags=["auto-controls"])

_VALID_HINT_FIELDS = set(ButtonHints.model_fields.keys()) | {"leftStick", "rightStick"}


class ScanControlsRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    merge: bool = False
    process_name: str | None = Field(alias="processName", default=None, max_length=120)


class OverrideHintRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    process_name: str = Field(alias="processName", min_length=1, max_length=120)
    key: str = Field(min_length=1, max_length=24)
    value: str = Field(max_length=40)


class ApproveMacrosRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    process_name: str = Field(alias="processName", min_length=1, max_length=120)
    macro_ids: list[str] = Field(alias="macroIds", default_factory=list, max_length=8)


class ContextModeRequest(BaseModel):
    mode: ControlContext


class WatcherToggleRequest(BaseModel):
    enabled: bool


class LookupRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    process_name: str = Field(alias="processName", min_length=1, max_length=120)
    window_title: str = Field(alias="windowTitle", default="", max_length=160)


def _find_binding_by_pattern(runtime: HostRuntime, pattern: str) -> GameBinding | None:
    needle = pattern.strip().lower()
    for binding in runtime.profile_store.list_bindings():
        if binding.pattern.lower() == needle:
            return binding
    return None


@router.get("/status")
async def get_auto_controls_status(request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    return {
        "ocrEnabled": runtime.settings.ocr_enabled,
        "ocrProvider": describe_ocr_provider(runtime.settings),
        "lookupEnabled": runtime.settings.auto_lookup_enabled,
        "lookupCacheCount": runtime.lookup_cache.count(),
        "watcherEnabled": runtime.prompt_watcher.enabled,
        "contextMode": runtime.context_mode,
        "source": runtime.active_resolved.source,
        "sourceLabel": runtime.active_resolved.source_label,
        "confidence": runtime.active_resolved.confidence,
    }


@router.post("/scan")
async def scan_controls_screen(body: ScanControlsRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    if not runtime.settings.ocr_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="OCR screen scanning is disabled on the host.",
        )

    target_process = (body.process_name or runtime.active_resolved.process_name).strip()
    if not target_process:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active window detected. Focus the game's Controls screen first.",
        )

    png_path = await capture_screen_png(
        output_idx=runtime.settings.stream_output_index,
        scale_width=1440,
    )
    if png_path is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not capture screen frame. Check FFmpeg / desktop capture permissions.",
        )

    try:
        ocr = await analyze_image(png_path, runtime.settings, allow_vision=True)
    finally:
        png_path.unlink(missing_ok=True)

    if ocr.error and not ocr.lines and ocr.structured is None:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"OCR failed: {ocr.error}",
        )

    parsed = (
        parse_controls_from_structured(ocr.structured)
        if ocr.structured is not None
        else parse_controls_from_lines(ocr.lines)
    )

    if parsed.matched_count == 0 and not parsed.tips:
        return {
            "scanned": False,
            "provider": ocr.provider,
            "processName": target_process,
            "matchedCount": 0,
            "rawLineCount": len(ocr.lines),
            "sampleLines": ocr.lines[:10],
            "message": "No recognizable button labels found. Open Settings -> Controls and retry.",
            "active": runtime.active_resolved.model_dump(by_alias=True),
        }

    existing = _find_binding_by_pattern(runtime, target_process)
    base_profile_id = existing.profile_id if existing else runtime.active_resolved.profile.id
    merged_hints = (
        merge_hints(existing.button_hints or ButtonHints(), parsed.hints)
        if body.merge and existing is not None
        else parsed.hints
    )
    merged_tips = (
        list(dict.fromkeys([*(existing.tips or []), *parsed.tips]))[:10]
        if body.merge and existing is not None
        else parsed.tips
    )
    existing_pending = list(existing.pending_macros) if body.merge and existing else []
    known_ids = {m.id for m in existing_pending}
    pending_macros = [
        *existing_pending,
        *[m for m in parsed.pending_macros if m.id not in known_ids],
    ][:8]

    binding = runtime.profile_store.upsert_binding(
        CreateBindingRequest(
            pattern=target_process,
            profile_id=base_profile_id,
            controller_type=existing.controller_type if existing else None,
            label=f"{target_process} (Scanned)",
            button_hints=merged_hints,
            menu_hints=existing.menu_hints if existing else None,
            tips=merged_tips or None,
            combos=existing.combos if existing else None,
            pending_macros=pending_macros,
            source="scanned",
            confidence=min(0.95, 0.55 + parsed.matched_count * 0.05),
        )
    )
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)

    return {
        "scanned": True,
        "provider": ocr.provider,
        "processName": target_process,
        "matchedCount": parsed.matched_count,
        "rawLineCount": len(ocr.lines),
        "hints": merged_hints.model_dump(by_alias=True),
        "tips": merged_tips,
        "pendingMacros": [m.model_dump(by_alias=True) for m in pending_macros],
        "binding": binding.model_dump(by_alias=True),
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }


@router.post("/override-hint")
async def override_single_hint(body: OverrideHintRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    if body.key not in _VALID_HINT_FIELDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported button hint key '{body.key}'.",
        )

    target_process = body.process_name.strip()
    existing = _find_binding_by_pattern(runtime, target_process)
    base_profile = runtime.active_resolved.profile
    current_hints = (
        existing.button_hints
        if existing is not None and existing.button_hints is not None
        else runtime.active_resolved.button_hints
    )
    payload = current_hints.model_dump(by_alias=True)
    limit = 40 if body.key in {"dpad", "leftStick", "rightStick"} else 32
    payload[body.key] = body.value.strip()[:limit]
    next_hints = ButtonHints.model_validate(payload)

    binding = runtime.profile_store.upsert_binding(
        CreateBindingRequest(
            pattern=target_process,
            profile_id=existing.profile_id if existing else base_profile.id,
            controller_type=existing.controller_type if existing else None,
            label=existing.label if existing else target_process,
            button_hints=next_hints,
            menu_hints=existing.menu_hints if existing else None,
            tips=existing.tips if existing else list(runtime.active_resolved.tips),
            combos=existing.combos if existing else list(runtime.active_resolved.combos),
            pending_macros=list(existing.pending_macros) if existing else [],
            source="user_override",
            confidence=1.0,
        )
    )
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {
        "binding": binding.model_dump(by_alias=True),
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }


@router.post("/approve-macros")
async def approve_pending_macros(body: ApproveMacrosRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    existing = _find_binding_by_pattern(runtime, body.process_name)
    if existing is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No binding found for '{body.process_name}'.",
        )

    approved_set = set(body.macro_ids)
    to_enable = [m for m in existing.pending_macros if m.id in approved_set]
    remaining = [m for m in existing.pending_macros if m.id not in approved_set]
    current_combos = list(existing.combos or [])
    known_ids = {m.id for m in current_combos}
    merged_combos = [*current_combos, *[m for m in to_enable if m.id not in known_ids]][:8]

    binding = runtime.profile_store.upsert_binding(
        CreateBindingRequest(
            pattern=existing.pattern,
            profile_id=existing.profile_id,
            controller_type=existing.controller_type,
            label=existing.label,
            button_hints=existing.button_hints,
            menu_hints=existing.menu_hints,
            tips=existing.tips,
            combos=merged_combos,
            pending_macros=remaining,
            source=existing.source,
            confidence=existing.confidence,
        )
    )
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {
        "binding": binding.model_dump(by_alias=True),
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }


@router.post("/context")
async def set_control_context(body: ContextModeRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    runtime.context_mode = body.mode
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {
        "contextMode": runtime.context_mode,
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }


@router.post("/watcher")
async def toggle_prompt_watcher(body: WatcherToggleRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    runtime.prompt_watcher.set_enabled(body.enabled)
    if not body.enabled:
        await runtime.hub.broadcast_clients({"type": "prompt_pulse", "prompts": []})
    await runtime.notify_state_change(include_clients=False)
    return {"watcherEnabled": runtime.prompt_watcher.enabled}


@router.post("/lookup")
async def trigger_game_lookup(body: LookupRequest, request: Request) -> dict[str, Any]:
    runtime: HostRuntime = request.app.state.runtime
    entry = await runtime.lookup_cache.lookup_game(
        body.process_name,
        body.window_title,
        force=True,
    )
    runtime.resolve_and_apply_profile()
    await runtime.notify_state_change(include_clients=True)
    return {
        "found": bool(entry and entry.found),
        "entry": entry.model_dump(by_alias=True) if entry else None,
        "active": runtime.active_resolved.model_dump(by_alias=True),
    }
