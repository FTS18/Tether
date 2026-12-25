from app.domain.models import ControllerType, DriverKind, InputSnapshot
from app.drivers.base import RumbleCallback


class NoopGamepadDriver:
    """In-memory fallback used when ViGEmBus is unavailable or in tests."""

    def __init__(self, controller_type: ControllerType) -> None:
        self._controller_type: ControllerType = controller_type
        self.last_state: InputSnapshot = InputSnapshot()
        self.closed: bool = False
        self._rumble_listener: RumbleCallback | None = None

    @property
    def controller_type(self) -> ControllerType:
        return self._controller_type

    @property
    def driver_kind(self) -> DriverKind:
        return "noop"

    def set_rumble_listener(self, callback: RumbleCallback | None) -> None:
        self._rumble_listener = callback

    def apply_state(self, state: InputSnapshot) -> None:
        if self.closed:
            return
        self.last_state = state

    def reset(self) -> None:
        self.last_state = InputSnapshot()

    def close(self) -> None:
        self._rumble_listener = None
        self.last_state = InputSnapshot()
        self.closed = True
