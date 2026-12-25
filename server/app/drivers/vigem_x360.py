import contextlib
import logging
from typing import Any

import vgamepad as vg

from app.domain.models import ButtonName, ControllerType, DriverKind, InputSnapshot
from app.drivers.base import RumbleCallback

logger = logging.getLogger(__name__)

_XUSB_MAP: dict[ButtonName, int] = {
    ButtonName.SOUTH: vg.XUSB_BUTTON.XUSB_GAMEPAD_A,
    ButtonName.EAST: vg.XUSB_BUTTON.XUSB_GAMEPAD_B,
    ButtonName.WEST: vg.XUSB_BUTTON.XUSB_GAMEPAD_X,
    ButtonName.NORTH: vg.XUSB_BUTTON.XUSB_GAMEPAD_Y,
    ButtonName.LB: vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_SHOULDER,
    ButtonName.RB: vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_SHOULDER,
    ButtonName.BACK: vg.XUSB_BUTTON.XUSB_GAMEPAD_BACK,
    ButtonName.START: vg.XUSB_BUTTON.XUSB_GAMEPAD_START,
    ButtonName.GUIDE: vg.XUSB_BUTTON.XUSB_GAMEPAD_GUIDE,
    ButtonName.LS: vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_THUMB,
    ButtonName.RS: vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_THUMB,
    ButtonName.DPAD_UP: vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_UP,
    ButtonName.DPAD_DOWN: vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_DOWN,
    ButtonName.DPAD_LEFT: vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_LEFT,
    ButtonName.DPAD_RIGHT: vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_RIGHT,
}


class ViGEmXbox360Driver:
    def __init__(self) -> None:
        self._pad = vg.VX360Gamepad()
        self._pressed: set[ButtonName] = set()
        self._closed = False
        self._rumble_listener: RumbleCallback | None = None
        self._registered = False

    @property
    def controller_type(self) -> ControllerType:
        return "xbox360"

    @property
    def driver_kind(self) -> DriverKind:
        return "vigem"

    def set_rumble_listener(self, callback: RumbleCallback | None) -> None:
        self._rumble_listener = callback
        if callback is None or self._registered or self._closed:
            return

        def _on_notify(
            client: Any,
            target: Any,
            large_motor: int,
            small_motor: int,
            led_number: int,
            user_data: Any,
        ) -> None:
            del client, target, led_number, user_data
            listener = self._rumble_listener
            if listener is None or self._closed:
                return
            listener(
                max(0.0, min(1.0, large_motor / 255.0)),
                max(0.0, min(1.0, small_motor / 255.0)),
            )

        with contextlib.suppress(Exception):
            self._pad.register_notification(callback_function=_on_notify)
            self._registered = True

    def apply_state(self, state: InputSnapshot) -> None:
        if self._closed:
            return

        next_pressed = set(state.buttons)
        for btn in self._pressed - next_pressed:
            self._pad.release_button(button=_XUSB_MAP[btn])
        for btn in next_pressed - self._pressed:
            self._pad.press_button(button=_XUSB_MAP[btn])
        self._pressed = next_pressed

        self._pad.left_joystick_float(
            x_value_float=state.left_stick.x,
            y_value_float=state.left_stick.y,
        )
        self._pad.right_joystick_float(
            x_value_float=state.right_stick.x,
            y_value_float=state.right_stick.y,
        )
        self._pad.left_trigger_float(value_float=state.lt)
        self._pad.right_trigger_float(value_float=state.rt)
        self._pad.update()

    def reset(self) -> None:
        if self._closed:
            return
        self._pressed.clear()
        self._pad.reset()
        self._pad.update()

    def close(self) -> None:
        if self._closed:
            return
        self._rumble_listener = None
        self.reset()
        self._closed = True
        with contextlib.suppress(Exception):
            self._pad.unregister_notification()
        del self._pad
