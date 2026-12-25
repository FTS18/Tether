import contextlib
from typing import Any

import vgamepad as vg

from app.domain.models import ButtonName, ControllerType, DriverKind, InputSnapshot
from app.drivers.base import RumbleCallback

_DS4_MAP: dict[ButtonName, int] = {
    ButtonName.SOUTH: vg.DS4_BUTTONS.DS4_BUTTON_CROSS,
    ButtonName.EAST: vg.DS4_BUTTONS.DS4_BUTTON_CIRCLE,
    ButtonName.WEST: vg.DS4_BUTTONS.DS4_BUTTON_SQUARE,
    ButtonName.NORTH: vg.DS4_BUTTONS.DS4_BUTTON_TRIANGLE,
    ButtonName.LB: vg.DS4_BUTTONS.DS4_BUTTON_SHOULDER_LEFT,
    ButtonName.RB: vg.DS4_BUTTONS.DS4_BUTTON_SHOULDER_RIGHT,
    ButtonName.BACK: vg.DS4_BUTTONS.DS4_BUTTON_SHARE,
    ButtonName.START: vg.DS4_BUTTONS.DS4_BUTTON_OPTIONS,
    ButtonName.LS: vg.DS4_BUTTONS.DS4_BUTTON_THUMB_LEFT,
    ButtonName.RS: vg.DS4_BUTTONS.DS4_BUTTON_THUMB_RIGHT,
}

_DS4_DPAD_LOOKUP: dict[tuple[bool, bool, bool, bool], int] = {
    (True, False, False, False): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTH,
    (True, False, False, True): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTHEAST,
    (False, False, False, True): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_EAST,
    (False, True, False, True): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTHEAST,
    (False, True, False, False): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTH,
    (False, True, True, False): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_SOUTHWEST,
    (False, False, True, False): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_WEST,
    (True, False, True, False): vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NORTHWEST,
}


def _resolve_dpad(buttons: set[ButtonName]) -> int:
    up = ButtonName.DPAD_UP in buttons
    down = ButtonName.DPAD_DOWN in buttons
    left = ButtonName.DPAD_LEFT in buttons
    right = ButtonName.DPAD_RIGHT in buttons
    if up and down:
        up = down = False
    if left and right:
        left = right = False
    return _DS4_DPAD_LOOKUP.get(
        (up, down, left, right),
        vg.DS4_DPAD_DIRECTIONS.DS4_BUTTON_DPAD_NONE,
    )


class ViGEmDualShock4Driver:
    def __init__(self) -> None:
        self._pad = vg.VDS4Gamepad()
        self._pressed: set[ButtonName] = set()
        self._guide_pressed = False
        self._closed = False
        self._rumble_listener: RumbleCallback | None = None
        self._registered = False

    @property
    def controller_type(self) -> ControllerType:
        return "ds4"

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
            lightbar_color: Any,
            user_data: Any,
        ) -> None:
            del client, target, lightbar_color, user_data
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

        next_all = set(state.buttons)
        next_mapped = {btn for btn in next_all if btn in _DS4_MAP}
        for btn in self._pressed - next_mapped:
            self._pad.release_button(button=_DS4_MAP[btn])
        for btn in next_mapped - self._pressed:
            self._pad.press_button(button=_DS4_MAP[btn])
        self._pressed = next_mapped

        guide_next = ButtonName.GUIDE in next_all
        if guide_next != self._guide_pressed:
            if guide_next:
                self._pad.press_special_button(
                    special_button=vg.DS4_SPECIAL_BUTTONS.DS4_SPECIAL_BUTTON_PS
                )
            else:
                self._pad.release_special_button(
                    special_button=vg.DS4_SPECIAL_BUTTONS.DS4_SPECIAL_BUTTON_PS
                )
            self._guide_pressed = guide_next

        self._pad.directional_pad(direction=_resolve_dpad(next_all))
        # DS4 HID stick Y axis runs downward (+1 down, -1 up); flip from canonical Y-up.
        self._pad.left_joystick_float(
            x_value_float=state.left_stick.x,
            y_value_float=-state.left_stick.y,
        )
        self._pad.right_joystick_float(
            x_value_float=state.right_stick.x,
            y_value_float=-state.right_stick.y,
        )
        self._pad.left_trigger_float(value_float=state.lt)
        self._pad.right_trigger_float(value_float=state.rt)
        self._pad.update()

    def reset(self) -> None:
        if self._closed:
            return
        self._pressed.clear()
        self._guide_pressed = False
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
