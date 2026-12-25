import ctypes
import logging
import os
import sys
from ctypes import wintypes

from app.domain.models import ForegroundWindowInfo

logger = logging.getLogger(__name__)

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_MAX_PATH_CHARS = 1024


def read_foreground_window() -> ForegroundWindowInfo:
    if sys.platform != "win32":
        return ForegroundWindowInfo()

    try:
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ForegroundWindowInfo()

        title_len = user32.GetWindowTextLengthW(hwnd)
        title = ""
        if title_len > 0:
            title_buf = ctypes.create_unicode_buffer(title_len + 1)
            user32.GetWindowTextW(hwnd, title_buf, title_len + 1)
            title = title_buf.value.strip()

        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        process_name = ""
        exe_path = ""
        if pid.value:
            handle = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if handle:
                try:
                    path_buf = ctypes.create_unicode_buffer(_MAX_PATH_CHARS)
                    size = wintypes.DWORD(_MAX_PATH_CHARS)
                    if kernel32.QueryFullProcessImageNameW(handle, 0, path_buf, ctypes.byref(size)):
                        exe_path = path_buf.value
                        process_name = os.path.basename(exe_path)
                finally:
                    kernel32.CloseHandle(handle)

        return ForegroundWindowInfo(
            process_name=process_name,
            window_title=title,
            exe_path=exe_path,
        )
    except Exception as exc:
        logger.debug("Foreground window probe failed: %s", exc)
        return ForegroundWindowInfo()
