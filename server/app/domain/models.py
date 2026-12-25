from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

ControllerType = Literal["xbox360", "ds4"]
LayoutKind = Literal["standard", "fighting", "racing", "retro"]
SlotStatus = Literal["empty", "connected", "reconnecting"]
DriverKind = Literal["vigem", "noop"]
HintSource = Literal[
    "manual",
    "user_override",
    "scanned",
    "steam_input",
    "config_parser",
    "lookup_cache",
    "genre_auto",
    "preset",
    "fallback",
]
ControlContext = Literal["gameplay", "menu"]

DEFAULT_SLOT_COLORS: dict[int, str] = {
    1: "#5ca9e6",
    2: "#e0705e",
    3: "#5ec28f",
    4: "#e5b25d",
}


class ButtonName(StrEnum):
    SOUTH = "south"
    EAST = "east"
    WEST = "west"
    NORTH = "north"
    LB = "lb"
    RB = "rb"
    BACK = "back"
    START = "start"
    GUIDE = "guide"
    LS = "ls"
    RS = "rs"
    DPAD_UP = "dpad_up"
    DPAD_DOWN = "dpad_down"
    DPAD_LEFT = "dpad_left"
    DPAD_RIGHT = "dpad_right"


class StickState(BaseModel):
    x: float = Field(default=0.0, ge=-1.0, le=1.0)
    y: float = Field(default=0.0, ge=-1.0, le=1.0)


class InputSnapshot(BaseModel):
    buttons: list[ButtonName] = Field(default_factory=list, max_length=20)
    left_stick: StickState = Field(default_factory=StickState)
    right_stick: StickState = Field(default_factory=StickState)
    lt: float = Field(default=0.0, ge=0.0, le=1.0)
    rt: float = Field(default=0.0, ge=0.0, le=1.0)


class ForegroundWindowInfo(BaseModel):
    process_name: str = ""
    window_title: str = ""
    exe_path: str = ""


class SlotSnapshot(BaseModel):
    slot: int = Field(ge=1, le=4)
    status: SlotStatus
    controller_type: ControllerType
    profile_id: str
    color: str = "#5ca9e6"
    reserved: bool = False
    client_id: str | None = None
    client_label: str | None = None
    driver_kind: DriverKind = "noop"
    active_buttons: list[ButtonName] = Field(default_factory=list)
    last_input_at: float | None = None


class DriverStatus(BaseModel):
    kind: DriverKind
    available: bool
    reason: str
