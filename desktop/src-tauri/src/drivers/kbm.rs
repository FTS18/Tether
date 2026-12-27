use std::collections::HashSet;

use crate::domain::{ButtonName, DriverKind, InputSnapshot};
use crate::drivers::VirtualGamepad;
use crate::input_bridge::{key_down, key_up, mouse_button_down, mouse_button_up, move_mouse, scroll_mouse};

const STICK_THRESHOLD: f32 = 0.35;
const TRIGGER_THRESHOLD: f32 = 0.35;
const MOUSE_LOOK_SPEED: f32 = 18.0;

const VK_W: u16 = 0x57;
const VK_A: u16 = 0x41;
const VK_S: u16 = 0x53;
const VK_D: u16 = 0x44;
const VK_E: u16 = 0x45;
const VK_Q: u16 = 0x51;
const VK_SPACE: u16 = 0x20;
const VK_LSHIFT: u16 = 0xA0;
const VK_LCONTROL: u16 = 0xA2;
const VK_ESCAPE: u16 = 0x1B;
const VK_TAB: u16 = 0x09;
const VK_F5: u16 = 0x74;
const VK_LEFT: u16 = 0x25;
const VK_UP: u16 = 0x26;
const VK_RIGHT: u16 = 0x27;
const VK_DOWN: u16 = 0x28;

pub struct DesiredKbmState {
    pub keys: HashSet<u16>,
    pub lmb: bool,
    pub rmb: bool,
    pub wheel_step: i32,
}

/// Pure translation from a gamepad snapshot into held keyboard/mouse state (unit-tested).
pub fn snapshot_to_kbm(state: &InputSnapshot, prev_lb: bool, prev_rb: bool) -> (DesiredKbmState, bool, bool) {
    let mut keys = HashSet::new();
    if state.left_stick.y > STICK_THRESHOLD {
        keys.insert(VK_W);
    }
    if state.left_stick.y < -STICK_THRESHOLD {
        keys.insert(VK_S);
    }
    if state.left_stick.x < -STICK_THRESHOLD {
        keys.insert(VK_A);
    }
    if state.left_stick.x > STICK_THRESHOLD {
        keys.insert(VK_D);
    }

    let mut lb = false;
    let mut rb = false;
    for btn in &state.buttons {
        match btn {
            ButtonName::South => {
                keys.insert(VK_SPACE);
            }
            ButtonName::East => {
                keys.insert(VK_LSHIFT);
            }
            ButtonName::West => {
                keys.insert(VK_E);
            }
            ButtonName::North => {
                keys.insert(VK_Q);
            }
            ButtonName::Ls => {
                keys.insert(VK_LCONTROL);
            }
            ButtonName::Rs => {
                keys.insert(VK_F5);
            }
            ButtonName::Start => {
                keys.insert(VK_ESCAPE);
            }
            ButtonName::Back => {
                keys.insert(VK_TAB);
            }
            ButtonName::DpadUp => {
                keys.insert(VK_UP);
            }
            ButtonName::DpadDown => {
                keys.insert(VK_DOWN);
            }
            ButtonName::DpadLeft => {
                keys.insert(VK_LEFT);
            }
            ButtonName::DpadRight => {
                keys.insert(VK_RIGHT);
            }
            ButtonName::Lb => lb = true,
            ButtonName::Rb => rb = true,
            ButtonName::Guide => {}
        }
    }

    let wheel_step = if lb && !prev_lb {
        120
    } else if rb && !prev_rb {
        -120
    } else {
        0
    };

    (
        DesiredKbmState {
            keys,
            lmb: state.rt > TRIGGER_THRESHOLD,
            rmb: state.lt > TRIGGER_THRESHOLD,
            wheel_step,
        },
        lb,
        rb,
    )
}

pub struct KbmDriver {
    held_keys: HashSet<u16>,
    lmb_held: bool,
    rmb_held: bool,
    prev_lb: bool,
    prev_rb: bool,
    rem_x: f32,
    rem_y: f32,
}

impl KbmDriver {
    pub fn new() -> Self {
        Self {
            held_keys: HashSet::new(),
            lmb_held: false,
            rmb_held: false,
            prev_lb: false,
            prev_rb: false,
            rem_x: 0.0,
            rem_y: 0.0,
        }
    }
}

impl Default for KbmDriver {
    fn default() -> Self {
        Self::new()
    }
}

impl VirtualGamepad for KbmDriver {
    fn driver_kind(&self) -> DriverKind {
        DriverKind::Kbm
    }

    fn apply_state(&mut self, state: &InputSnapshot) {
        let (desired, lb, rb) = snapshot_to_kbm(state, self.prev_lb, self.prev_rb);
        self.prev_lb = lb;
        self.prev_rb = rb;

        let to_release: Vec<u16> = self.held_keys.difference(&desired.keys).copied().collect();
        for vk in to_release {
            key_up(vk);
            self.held_keys.remove(&vk);
        }
        let to_press: Vec<u16> = desired.keys.difference(&self.held_keys).copied().collect();
        for vk in to_press {
            key_down(vk);
            self.held_keys.insert(vk);
        }

        if desired.lmb && !self.lmb_held {
            mouse_button_down("left");
            self.lmb_held = true;
        } else if !desired.lmb && self.lmb_held {
            mouse_button_up("left");
            self.lmb_held = false;
        }

        if desired.rmb && !self.rmb_held {
            mouse_button_down("right");
            self.rmb_held = true;
        } else if !desired.rmb && self.rmb_held {
            mouse_button_up("right");
            self.rmb_held = false;
        }

        if desired.wheel_step != 0 {
            scroll_mouse(desired.wheel_step);
        }

        let rx = state.right_stick.x;
        let ry = state.right_stick.y;
        if rx.abs() > 0.01 || ry.abs() > 0.01 {
            self.rem_x += rx * MOUSE_LOOK_SPEED;
            self.rem_y += -ry * MOUSE_LOOK_SPEED;
            let dx = self.rem_x.trunc() as i32;
            let dy = self.rem_y.trunc() as i32;
            self.rem_x -= dx as f32;
            self.rem_y -= dy as f32;
            if dx != 0 || dy != 0 {
                move_mouse(dx, dy);
            }
        } else {
            self.rem_x = 0.0;
            self.rem_y = 0.0;
        }
    }

    fn reset(&mut self) {
        let held: Vec<u16> = self.held_keys.drain().collect();
        for vk in held {
            key_up(vk);
        }
        if self.lmb_held {
            mouse_button_up("left");
            self.lmb_held = false;
        }
        if self.rmb_held {
            mouse_button_up("right");
            self.rmb_held = false;
        }
        self.prev_lb = false;
        self.prev_rb = false;
        self.rem_x = 0.0;
        self.rem_y = 0.0;
    }
}

impl Drop for KbmDriver {
    fn drop(&mut self) {
        self.reset();
    }
}
