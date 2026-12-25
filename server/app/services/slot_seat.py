from dataclasses import dataclass, field

from app.domain.models import (
    DEFAULT_SLOT_COLORS,
    ButtonName,
    ControllerType,
    SlotSnapshot,
    SlotStatus,
)
from app.drivers.base import VirtualGamepad


@dataclass
class Seat:
    slot: int
    status: SlotStatus = "empty"
    controller_type: ControllerType = "xbox360"
    profile_id: str = "xbox-standard"
    color: str = ""
    reserved: bool = False
    follow_auto: bool = True
    client_id: str | None = None
    client_label: str | None = None
    gamepad: VirtualGamepad | None = None
    active_buttons: list[ButtonName] = field(default_factory=list)
    last_input_at: float | None = None
    last_seen_at: float | None = None
    last_seq: int = -1

    def __post_init__(self) -> None:
        if not self.color:
            self.color = DEFAULT_SLOT_COLORS.get(self.slot, "#5ca9e6")

    def close_pad(self) -> None:
        if self.gamepad is not None:
            self.gamepad.close()
            self.gamepad = None
        self.active_buttons = []

    def clear(self) -> None:
        self.close_pad()
        self.status = "empty"
        self.reserved = False
        self.client_id = None
        self.client_label = None
        self.last_input_at = None
        self.last_seen_at = None
        self.last_seq = -1

    def swap_with(self, other: "Seat") -> None:
        if self.gamepad is not None:
            self.gamepad.reset()
        if other.gamepad is not None:
            other.gamepad.reset()

        swappable = (
            "status",
            "controller_type",
            "profile_id",
            "color",
            "reserved",
            "follow_auto",
            "client_id",
            "client_label",
            "gamepad",
            "active_buttons",
            "last_input_at",
            "last_seen_at",
            "last_seq",
        )
        for name in swappable:
            left = getattr(self, name)
            right = getattr(other, name)
            setattr(self, name, right)
            setattr(other, name, left)

    def to_snapshot(self) -> SlotSnapshot:
        return SlotSnapshot(
            slot=self.slot,
            status=self.status,
            controller_type=self.controller_type,
            profile_id=self.profile_id,
            color=self.color,
            reserved=self.reserved,
            client_id=self.client_id,
            client_label=self.client_label,
            driver_kind=self.gamepad.driver_kind if self.gamepad else "noop",
            active_buttons=list(self.active_buttons),
            last_input_at=self.last_input_at,
        )
