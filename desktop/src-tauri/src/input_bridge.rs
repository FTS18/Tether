use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_KEYUP,
    MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN,
    MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
    MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY,
};

fn send_inputs(inputs: &[INPUT]) {
    unsafe {
        SendInput(inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

fn mouse_event(dx: i32, dy: i32, data: i32, flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: data as u32,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn key_event(vk: u16, key_up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: 0,
                dwFlags: if key_up { KEYEVENTF_KEYUP } else { Default::default() },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

pub fn key_down(vk: u16) {
    send_inputs(&[key_event(vk, false)]);
}

pub fn key_up(vk: u16) {
    send_inputs(&[key_event(vk, true)]);
}

pub fn move_mouse(dx: i32, dy: i32) {
    send_inputs(&[mouse_event(dx.clamp(-400, 400), dy.clamp(-400, 400), 0, MOUSEEVENTF_MOVE)]);
}

pub fn mouse_button_down(button: &str) {
    let flag = match button {
        "right" => MOUSEEVENTF_RIGHTDOWN,
        "middle" => MOUSEEVENTF_MIDDLEDOWN,
        _ => MOUSEEVENTF_LEFTDOWN,
    };
    send_inputs(&[mouse_event(0, 0, 0, flag)]);
}

pub fn mouse_button_up(button: &str) {
    let flag = match button {
        "right" => MOUSEEVENTF_RIGHTUP,
        "middle" => MOUSEEVENTF_MIDDLEUP,
        _ => MOUSEEVENTF_LEFTUP,
    };
    send_inputs(&[mouse_event(0, 0, 0, flag)]);
}

pub fn click_mouse(button: &str) {
    let (down, up) = match button {
        "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    };
    send_inputs(&[mouse_event(0, 0, 0, down), mouse_event(0, 0, 0, up)]);
}

pub fn scroll_mouse(delta: i32) {
    send_inputs(&[mouse_event(0, 0, delta.clamp(-600, 600), MOUSEEVENTF_WHEEL)]);
}

pub fn scroll_horizontal(delta: i32) {
    send_inputs(&[mouse_event(0, 0, delta.clamp(-600, 600), MOUSEEVENTF_HWHEEL)]);
}

pub fn zoom_mouse(delta: i32) {
    const VK_CONTROL: u16 = 0x11;
    send_inputs(&[
        key_event(VK_CONTROL, false),
        mouse_event(0, 0, delta.clamp(-480, 480), MOUSEEVENTF_WHEEL),
        key_event(VK_CONTROL, true),
    ]);
}

pub fn trigger_hotkey(name: &str) {
    let codes: &[u16] = match name {
        "esc" => &[0x1B],
        "enter" => &[0x0D],
        "space" => &[0x20],
        "tab" => &[0x09],
        "backspace" => &[0x08],
        "alt_tab" => &[0x12, 0x09],
        "alt_shift_tab" => &[0x12, 0x10, 0x09],
        "win" => &[0x5B],
        "search" => &[0x5B, 0x53],
        "task_view" => &[0x5B, 0x09],
        "show_desktop" => &[0x5B, 0x44],
        "desktop_left" => &[0x11, 0x5B, 0x25],
        "desktop_right" => &[0x11, 0x5B, 0x27],
        "vol_mute" => &[0xAD],
        "vol_down" => &[0xAE],
        "vol_up" => &[0xAF],
        "digit_1" => &[0x31],
        "digit_2" => &[0x32],
        "digit_3" => &[0x33],
        "digit_4" => &[0x34],
        "digit_5" => &[0x35],
        "digit_6" => &[0x36],
        "digit_7" => &[0x37],
        "digit_8" => &[0x38],
        "digit_9" => &[0x39],
        "f3" => &[0x72],
        "f5" => &[0x74],
        _ => return,
    };

    let mut events = Vec::with_capacity(codes.len() * 2);
    for &vk in codes {
        events.push(key_event(vk, false));
    }
    for &vk in codes.iter().rev() {
        events.push(key_event(vk, true));
    }
    send_inputs(&events);
}
