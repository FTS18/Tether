use std::ptr;

use serde::Serialize;
use winapi::um::libloaderapi::{FreeLibrary, LoadLibraryW};
use winapi::um::winuser::{
    GetRawInputDeviceInfoW, GetRawInputDeviceList, RAWINPUTDEVICELIST, RIDI_DEVICENAME,
    RIM_TYPEKEYBOARD,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardDeviceInfo {
    pub id: String,
    pub name: String,
    pub raw_handle: usize,
}

pub fn friendly_keyboard_name(raw_path: &str, index: usize) -> String {
    let lower = raw_path.to_lowercase();
    let bus = if lower.contains("bthenum") || lower.contains("bth") {
        "Bluetooth"
    } else if lower.contains("usb") {
        "USB"
    } else if lower.contains("acpi") || lower.contains("ps2") || lower.contains("i8042") {
        "Built-in"
    } else {
        "HID"
    };
    let vid_pid = raw_path
        .split('#')
        .nth(1)
        .map(|s| s.to_uppercase())
        .filter(|s| s.contains("VID_"))
        .unwrap_or_default();
    if vid_pid.is_empty() {
        format!("{bus} Keyboard {index}")
    } else {
        format!("{bus} Keyboard {index} ({vid_pid})")
    }
}

pub fn enumerate_keyboards() -> Vec<KeyboardDeviceInfo> {
    let mut count = 0u32;
    let struct_size = std::mem::size_of::<RAWINPUTDEVICELIST>() as u32;
    let rc = unsafe { GetRawInputDeviceList(ptr::null_mut(), &mut count, struct_size) };
    if rc == u32::MAX || count == 0 {
        return Vec::new();
    }

    let mut list = vec![
        RAWINPUTDEVICELIST {
            hDevice: ptr::null_mut(),
            dwType: 0,
        };
        count as usize
    ];
    let got = unsafe { GetRawInputDeviceList(list.as_mut_ptr(), &mut count, struct_size) };
    if got == u32::MAX {
        return Vec::new();
    }

    let mut result = Vec::new();
    let mut idx = 1usize;
    for entry in list.into_iter().take(got as usize) {
        if entry.dwType != RIM_TYPEKEYBOARD {
            continue;
        }
        let mut char_len = 0u32;
        unsafe {
            GetRawInputDeviceInfoW(
                entry.hDevice,
                RIDI_DEVICENAME,
                ptr::null_mut(),
                &mut char_len,
            );
        }
        let mut buf = vec![0u16; char_len.max(1) as usize];
        let written = unsafe {
            GetRawInputDeviceInfoW(
                entry.hDevice,
                RIDI_DEVICENAME,
                buf.as_mut_ptr() as *mut _,
                &mut char_len,
            )
        };
        let raw_path = if written > 0 && written != u32::MAX {
            String::from_utf16_lossy(&buf[..written as usize])
                .trim_end_matches('\0')
                .to_string()
        } else {
            format!("handle:{}", entry.hDevice as usize)
        };
        let name = friendly_keyboard_name(&raw_path, idx);
        idx += 1;
        result.push(KeyboardDeviceInfo {
            id: raw_path,
            name,
            raw_handle: entry.hDevice as usize,
        });
    }
    result
}

/// Checks whether the user has optionally installed the Interception kernel driver library.
/// Tether never bundles or installs kernel filter drivers automatically.
pub fn is_interception_available() -> bool {
    let wide: Vec<u16> = "interception.dll\0".encode_utf16().collect();
    let handle = unsafe { LoadLibraryW(wide.as_ptr()) };
    if handle.is_null() {
        return false;
    }
    unsafe { FreeLibrary(handle) };
    true
}
