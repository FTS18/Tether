import ctypes
import sys
from typing import Literal

MouseButton = Literal["left", "right", "middle"]
HotkeyName = Literal[
    "esc",
    "enter",
    "space",
    "tab",
    "backspace",
    "alt_tab",
    "win",
    "vol_up",
    "vol_down",
    "vol_mute",
]

_INPUT_MOUSE = 0
_INPUT_KEYBOARD = 1
_MOUSEEVENTF_MOVE = 0x0001
_MOUSEEVENTF_LEFTDOWN = 0x0002
_MOUSEEVENTF_LEFTUP = 0x0004
_MOUSEEVENTF_RIGHTDOWN = 0x0008
_MOUSEEVENTF_RIGHTUP = 0x0010
_MOUSEEVENTF_MIDDLEDOWN = 0x0020
_MOUSEEVENTF_MIDDLEUP = 0x0040
_MOUSEEVENTF_WHEEL = 0x0800
_KEYEVENTF_KEYUP = 0x0002

_HOTKEY_CODES: dict[HotkeyName, tuple[int, ...]] = {
    "esc": (0x1B,),
    "enter": (0x0D,),
    "space": (0x20,),
    "tab": (0x09,),
    "backspace": (0x08,),
    "alt_tab": (0x12, 0x09),
    "win": (0x5B,),
    "vol_mute": (0xAD,),
    "vol_down": (0xAE,),
    "vol_up": (0xAF,),
}


if sys.platform == "win32":
    from ctypes import wintypes

    class _MouseInput(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    class _KeybdInput(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    class _InputUnion(ctypes.Union):
        _fields_ = [("mi", _MouseInput), ("ki", _KeybdInput)]

    class _InputStruct(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("union", _InputUnion)]

    def _send(items: list[_InputStruct]) -> None:
        arr = (_InputStruct * len(items))(*items)
        ctypes.windll.user32.SendInput(len(items), arr, ctypes.sizeof(_InputStruct))

    def move_mouse(dx: int, dy: int) -> None:
        clamped_x = max(-400, min(400, dx))
        clamped_y = max(-400, min(400, dy))
        item = _InputStruct(
            type=_INPUT_MOUSE,
            union=_InputUnion(
                mi=_MouseInput(dx=clamped_x, dy=clamped_y, dwFlags=_MOUSEEVENTF_MOVE)
            ),
        )
        _send([item])

    def click_mouse(button: MouseButton) -> None:
        flags = {
            "left": (_MOUSEEVENTF_LEFTDOWN, _MOUSEEVENTF_LEFTUP),
            "right": (_MOUSEEVENTF_RIGHTDOWN, _MOUSEEVENTF_RIGHTUP),
            "middle": (_MOUSEEVENTF_MIDDLEDOWN, _MOUSEEVENTF_MIDDLEUP),
        }[button]
        _send(
            [
                _InputStruct(
                    type=_INPUT_MOUSE,
                    union=_InputUnion(mi=_MouseInput(dwFlags=flags[0])),
                ),
                _InputStruct(
                    type=_INPUT_MOUSE,
                    union=_InputUnion(mi=_MouseInput(dwFlags=flags[1])),
                ),
            ]
        )

    def scroll_mouse(delta: int) -> None:
        clamped = max(-600, min(600, delta))
        _send(
            [
                _InputStruct(
                    type=_INPUT_MOUSE,
                    union=_InputUnion(
                        mi=_MouseInput(mouseData=clamped, dwFlags=_MOUSEEVENTF_WHEEL)
                    ),
                )
            ]
        )

    def trigger_hotkey(name: HotkeyName) -> None:
        codes = _HOTKEY_CODES[name]
        events = [
            _InputStruct(type=_INPUT_KEYBOARD, union=_InputUnion(ki=_KeybdInput(wVk=code)))
            for code in codes
        ]
        events.extend(
            _InputStruct(
                type=_INPUT_KEYBOARD,
                union=_InputUnion(ki=_KeybdInput(wVk=code, dwFlags=_KEYEVENTF_KEYUP)),
            )
            for code in reversed(codes)
        )
        _send(events)

else:

    def move_mouse(dx: int, dy: int) -> None:
        del dx, dy

    def click_mouse(button: MouseButton) -> None:
        del button

    def scroll_mouse(delta: int) -> None:
        del delta

    def trigger_hotkey(name: HotkeyName) -> None:
        del name
