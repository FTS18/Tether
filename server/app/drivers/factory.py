import logging

from app.config import DriverMode
from app.core.errors import DriverUnavailableError
from app.domain.models import ControllerType, DriverStatus
from app.drivers.base import VirtualGamepad
from app.drivers.noop_driver import NoopGamepadDriver

logger = logging.getLogger(__name__)


def probe_driver_status(mode: DriverMode) -> DriverStatus:
    if mode == "noop":
        return DriverStatus(
            kind="noop",
            available=True,
            reason="Simulation mode enabled via DRIVER_MODE=noop.",
        )

    try:
        from app.drivers.vigem_x360 import ViGEmXbox360Driver

        probe = ViGEmXbox360Driver()
        probe.close()
        return DriverStatus(kind="vigem", available=True, reason="ViGEmBus active.")
    except Exception as exc:
        reason = f"ViGEmBus unavailable ({type(exc).__name__}: {exc})."
        if mode == "vigem":
            return DriverStatus(kind="vigem", available=False, reason=reason)
        logger.warning("%s Falling back to simulation driver.", reason)
        return DriverStatus(kind="noop", available=False, reason=reason)


class GamepadDriverFactory:
    def __init__(self, mode: DriverMode) -> None:
        self._mode = mode
        self._status = probe_driver_status(mode)

    @property
    def status(self) -> DriverStatus:
        return self._status

    def create(self, controller_type: ControllerType) -> VirtualGamepad:
        if self._status.kind == "noop":
            return NoopGamepadDriver(controller_type)

        if not self._status.available:
            raise DriverUnavailableError(self._status.reason)

        if controller_type == "ds4":
            from app.drivers.vigem_ds4 import ViGEmDualShock4Driver

            return ViGEmDualShock4Driver()

        from app.drivers.vigem_x360 import ViGEmXbox360Driver

        return ViGEmXbox360Driver()
