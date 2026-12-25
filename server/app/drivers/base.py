from collections.abc import Callable
from typing import Protocol

from app.domain.models import ControllerType, DriverKind, InputSnapshot

RumbleCallback = Callable[[float, float], None]


class VirtualGamepad(Protocol):
    @property
    def controller_type(self) -> ControllerType: ...

    @property
    def driver_kind(self) -> DriverKind: ...

    def set_rumble_listener(self, callback: RumbleCallback | None) -> None: ...

    def apply_state(self, state: InputSnapshot) -> None: ...

    def reset(self) -> None: ...

    def close(self) -> None: ...
