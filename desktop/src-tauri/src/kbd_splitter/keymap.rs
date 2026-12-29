use std::collections::HashSet;

use crate::domain::{ButtonName, InputSnapshot, StickState};

// Win32 Virtual-Key codes for the default WASD virtual gamepad preset.
pub const VK_BACK: u16 = 0x08;
pub const VK_TAB: u16 = 0x09;
pub const VK_RETURN: u16 = 0x0D;
pub const VK_SHIFT: u16 = 0x10;
pub const VK_CONTROL: u16 = 0x11;
pub const VK_MENU: u16 = 0x12; // Alt
pub const VK_SPACE: u16 = 0x20;
pub const VK_LEFT: u16 = 0x25;
pub const VK_UP: u16 = 0x26;
pub const VK_RIGHT: u16 = 0x27;
pub const VK_DOWN: u16 = 0x28;
pub const VK_A: u16 = 0x41;
pub const VK_C: u16 = 0x43;
pub const VK_D: u16 = 0x44;
pub const VK_E: u16 = 0x45;
pub const VK_I: u16 = 0x49;
pub const VK_J: u16 = 0x4A;
pub const VK_K: u16 = 0x4B;
pub const VK_L: u16 = 0x4C;
pub const VK_Q: u16 = 0x51;
pub const VK_S: u16 = 0x53;
pub const VK_V: u16 = 0x56;
pub const VK_W: u16 = 0x57;
pub const VK_LSHIFT: u16 = 0xA0;
pub const VK_RSHIFT: u16 = 0xA1;
pub const VK_LCONTROL: u16 = 0xA2;
pub const VK_RCONTROL: u16 = 0xA3;
pub const VK_LMENU: u16 = 0xA4;
pub const VK_RMENU: u16 = 0xA5;

fn normalize_vk(vk: u16) -> u16 {
    match vk {
        VK_LSHIFT | VK_RSHIFT => VK_SHIFT,
        VK_LCONTROL | VK_RCONTROL => VK_CONTROL,
        VK_LMENU | VK_RMENU => VK_MENU,
        other => other,
    }
}

/// Returns true only for keys actively mapped to the virtual gamepad so Esc, Win,
/// F-keys, Alt+Tab, and Ctrl shortcuts stay usable even when all keyboards are mapped.
pub fn is_mapped_game_vk(vk: u16) -> bool {
    matches!(
        normalize_vk(vk),
        VK_W | VK_A
            | VK_S
            | VK_D
            | VK_UP
            | VK_DOWN
            | VK_LEFT
            | VK_RIGHT
            | VK_J
            | VK_K
            | VK_L
            | VK_I
            | VK_Q
            | VK_E
            | VK_C
            | VK_V
            | VK_SHIFT
            | VK_SPACE
            | VK_RETURN
            | VK_TAB
            | VK_BACK
    )
}

#[derive(Default, Clone)]
pub struct KeyboardState {
    pressed: HashSet<u16>,
}

impl KeyboardState {
    pub fn set_key(&mut self, vk: u16, down: bool) -> bool {
        let code = normalize_vk(vk);
        if down {
            self.pressed.insert(code)
        } else {
            self.pressed.remove(&code)
        }
    }

    pub fn clear(&mut self) {
        self.pressed.clear();
    }

    /// Ctrl + Alt + Shift + K immediately releases all mapped keyboards.
    pub fn is_panic_combo(&self) -> bool {
        self.pressed.contains(&VK_CONTROL)
            && self.pressed.contains(&VK_MENU)
            && self.pressed.contains(&VK_SHIFT)
            && self.pressed.contains(&VK_K)
    }

    pub fn to_snapshot(&self) -> InputSnapshot {
        let mut lx = 0.0f32;
        let mut ly = 0.0f32;
        if self.pressed.contains(&VK_A) {
            lx -= 1.0;
        }
        if self.pressed.contains(&VK_D) {
            lx += 1.0;
        }
        if self.pressed.contains(&VK_W) {
            ly += 1.0;
        }
        if self.pressed.contains(&VK_S) {
            ly -= 1.0;
        }
        let mag = (lx * lx + ly * ly).sqrt();
        if mag > 1.0 {
            lx /= mag;
            ly /= mag;
        }

        let mut buttons = Vec::new();
        for (vk, btn) in [
            (VK_UP, ButtonName::DpadUp),
            (VK_DOWN, ButtonName::DpadDown),
            (VK_LEFT, ButtonName::DpadLeft),
            (VK_RIGHT, ButtonName::DpadRight),
            (VK_J, ButtonName::West),
            (VK_K, ButtonName::South),
            (VK_L, ButtonName::East),
            (VK_I, ButtonName::North),
            (VK_Q, ButtonName::Lb),
            (VK_E, ButtonName::Rb),
            (VK_RETURN, ButtonName::Start),
            (VK_TAB, ButtonName::Back),
            (VK_BACK, ButtonName::Back),
            (VK_C, ButtonName::Ls),
            (VK_V, ButtonName::Rs),
        ] {
            if self.pressed.contains(&vk) && !buttons.contains(&btn) {
                buttons.push(btn);
            }
        }

        InputSnapshot {
            buttons,
            left_stick: StickState { x: lx, y: ly },
            right_stick: StickState { x: 0.0, y: 0.0 },
            lt: if self.pressed.contains(&VK_SHIFT) { 1.0 } else { 0.0 },
            rt: if self.pressed.contains(&VK_SPACE) { 1.0 } else { 0.0 },
            ..InputSnapshot::default()
        }
    }
}
