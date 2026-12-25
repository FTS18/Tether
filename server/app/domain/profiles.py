from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import ButtonName, ControlContext, ControllerType, HintSource, LayoutKind

FaceButtonLayout = Literal["quad", "six_button"]

SOURCE_LABELS: dict[HintSource, str] = {
    "manual": "Manual",
    "user_override": "Edited",
    "scanned": "Scanned",
    "steam_input": "Steam Input",
    "config_parser": "Config",
    "lookup_cache": "Auto · Lookup",
    "genre_auto": "Auto · Genre",
    "preset": "Verified",
    "fallback": "Standard",
}


class ProfileFeatures(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    left_stick: bool = Field(alias="leftStick", default=True)
    right_stick: bool = Field(alias="rightStick", default=True)
    dpad: bool = True
    triggers_analog: bool = Field(alias="triggersAnalog", default=True)
    shoulders: bool = True
    face_buttons: FaceButtonLayout = Field(alias="faceButtons", default="quad")
    system_buttons: bool = Field(alias="systemButtons", default=True)
    stick_clicks: bool = Field(alias="stickClicks", default=True)


class ButtonLabels(BaseModel):
    south: str
    east: str
    west: str
    north: str
    lb: str
    rb: str
    lt: str
    rt: str
    back: str
    start: str
    guide: str
    ls: str
    rs: str


class ButtonHints(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    south: str = Field(default="", max_length=32)
    east: str = Field(default="", max_length=32)
    west: str = Field(default="", max_length=32)
    north: str = Field(default="", max_length=32)
    lb: str = Field(default="", max_length=32)
    rb: str = Field(default="", max_length=32)
    lt: str = Field(default="", max_length=32)
    rt: str = Field(default="", max_length=32)
    back: str = Field(default="", max_length=32)
    start: str = Field(default="", max_length=32)
    guide: str = Field(default="", max_length=32)
    ls: str = Field(default="", max_length=32)
    rs: str = Field(default="", max_length=32)
    dpad: str = Field(default="", max_length=40)
    left_stick: str = Field(alias="leftStick", default="", max_length=40)
    right_stick: str = Field(alias="rightStick", default="", max_length=40)


class MacroCombo(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=24)
    buttons: list[ButtonName] = Field(default_factory=list, max_length=6)
    lt: float = Field(default=0.0, ge=0.0, le=1.0)
    rt: float = Field(default=0.0, ge=0.0, le=1.0)
    right_stick_y: float = Field(alias="rightStickY", default=0.0, ge=-1.0, le=1.0)
    hold_ms: int = Field(alias="holdMs", default=160, ge=60, le=1200)


class ControllerProfile(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=2, max_length=64, pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=240)
    controller_type: ControllerType = Field(alias="controllerType")
    layout_kind: LayoutKind = Field(alias="layoutKind")
    match_patterns: list[str] = Field(alias="matchPatterns", default_factory=list)
    features: ProfileFeatures
    button_labels: ButtonLabels = Field(alias="buttonLabels")
    button_hints: ButtonHints = Field(alias="buttonHints", default_factory=ButtonHints)
    menu_hints: ButtonHints | None = Field(alias="menuHints", default=None)
    tips: list[str] = Field(default_factory=list, max_length=10)
    combos: list[MacroCombo] = Field(default_factory=list, max_length=8)
    built_in: bool = Field(alias="builtIn", default=False)


class GameBinding(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=80)
    pattern: str = Field(min_length=2, max_length=120)
    profile_id: str = Field(alias="profileId", min_length=2, max_length=64)
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)
    label: str = Field(default="", max_length=80)
    button_hints: ButtonHints | None = Field(alias="buttonHints", default=None)
    menu_hints: ButtonHints | None = Field(alias="menuHints", default=None)
    tips: list[str] | None = Field(default=None, max_length=10)
    combos: list[MacroCombo] | None = Field(default=None, max_length=8)
    pending_macros: list[MacroCombo] = Field(
        alias="pendingMacros",
        default_factory=list,
        max_length=8,
    )
    source: HintSource = "user_override"
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class CreateBindingRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    pattern: str = Field(min_length=2, max_length=120)
    profile_id: str = Field(alias="profileId", min_length=2, max_length=64)
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)
    label: str = Field(default="", max_length=80)
    button_hints: ButtonHints | None = Field(alias="buttonHints", default=None)
    menu_hints: ButtonHints | None = Field(alias="menuHints", default=None)
    tips: list[str] | None = Field(default=None, max_length=10)
    combos: list[MacroCombo] | None = Field(default=None, max_length=8)
    pending_macros: list[MacroCombo] = Field(
        alias="pendingMacros",
        default_factory=list,
        max_length=8,
    )
    source: HintSource = "user_override"
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class ResolvedProfile(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    profile: ControllerProfile
    controller_type: ControllerType = Field(alias="controllerType")
    matched_by: str | None = Field(alias="matchedBy", default=None)
    process_name: str = Field(alias="processName", default="")
    window_title: str = Field(alias="windowTitle", default="")
    auto_mode: bool = Field(alias="autoMode", default=True)
    source: HintSource = "fallback"
    source_label: str = Field(alias="sourceLabel", default="Standard")
    confidence: float = Field(default=0.2, ge=0.0, le=1.0)
    context_mode: ControlContext = Field(alias="contextMode", default="gameplay")
    button_hints: ButtonHints = Field(alias="buttonHints", default_factory=ButtonHints)
    menu_hints: ButtonHints | None = Field(alias="menuHints", default=None)
    tips: list[str] = Field(default_factory=list)
    combos: list[MacroCombo] = Field(default_factory=list)
    pending_macros: list[MacroCombo] = Field(alias="pendingMacros", default_factory=list)


DEFAULT_MENU_HINTS = ButtonHints(
    south="Confirm",
    east="Back",
    west="Options",
    north="Info",
    lb="Prev Tab",
    rb="Next Tab",
    lt="Page Up",
    rt="Page Down",
    back="Filter",
    start="Close Menu",
    guide="Guide",
    ls="Jump",
    rs="Scroll",
    dpad="Navigate",
    leftStick="Navigate",
    rightStick="Scroll",
)


def merge_hints(base: ButtonHints, override: ButtonHints | None) -> ButtonHints:
    if override is None:
        return base
    merged = base.model_dump()
    for key, val in override.model_dump().items():
        if isinstance(val, str) and val.strip():
            merged[key] = val.strip()
    return ButtonHints.model_validate(merged)
