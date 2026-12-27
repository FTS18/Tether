use std::sync::{Arc, Mutex};
use std::time::Instant;

use vigem_client::{Client, DS4Report, DualShock4Wired, TargetId, XButtons, XGamepad, Xbox360Wired};

use crate::domain::{ButtonName, ControllerType, DriverKind, InputSnapshot};
use crate::drivers::{RumbleCallback, VirtualGamepad};

// Standard ViGEm DualShock 4 HID bit flags (lower 4 bits hold D-pad hat 0..8).
const DS4_SQUARE: u16 = 1 << 4;
const DS4_CROSS: u16 = 1 << 5;
const DS4_CIRCLE: u16 = 1 << 6;
const DS4_TRIANGLE: u16 = 1 << 7;
const DS4_L1: u16 = 1 << 8;
const DS4_R1: u16 = 1 << 9;
const DS4_SHARE: u16 = 1 << 12;
const DS4_OPTIONS: u16 = 1 << 13;
const DS4_L3: u16 = 1 << 14;
const DS4_R3: u16 = 1 << 15;

fn clamp_i16(val: f32) -> i16 {
    (val.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

fn clamp_u8_trigger(val: f32) -> u8 {
    (val.clamp(0.0, 1.0) * 255.0).round() as u8
}

fn clamp_u8_stick(val: f32) -> u8 {
    (((val.clamp(-1.0, 1.0) + 1.0) * 0.5) * 255.0).round() as u8
}

pub struct VigemX360Pad {
    target: Xbox360Wired<Arc<Client>>,
    rumble_slot: Arc<Mutex<Option<RumbleCallback>>>,
    _notif_started: bool,
}

impl VirtualGamepad for VigemX360Pad {
    fn driver_kind(&self) -> DriverKind {
        DriverKind::Vigem
    }

    fn apply_state(&mut self, state: &InputSnapshot) {
        let mut mask: u16 = 0;
        for btn in &state.buttons {
            mask |= match btn {
                ButtonName::South => XButtons::A,
                ButtonName::East => XButtons::B,
                ButtonName::West => XButtons::X,
                ButtonName::North => XButtons::Y,
                ButtonName::Lb => XButtons::LB,
                ButtonName::Rb => XButtons::RB,
                ButtonName::Back => XButtons::BACK,
                ButtonName::Start => XButtons::START,
                ButtonName::Guide => XButtons::GUIDE,
                ButtonName::Ls => XButtons::LTHUMB,
                ButtonName::Rs => XButtons::RTHUMB,
                ButtonName::DpadUp => XButtons::UP,
                ButtonName::DpadDown => XButtons::DOWN,
                ButtonName::DpadLeft => XButtons::LEFT,
                ButtonName::DpadRight => XButtons::RIGHT,
            };
        }
        let report = XGamepad {
            buttons: XButtons(mask),
            left_trigger: clamp_u8_trigger(state.lt),
            right_trigger: clamp_u8_trigger(state.rt),
            thumb_lx: clamp_i16(state.left_stick.x),
            thumb_ly: clamp_i16(state.left_stick.y),
            thumb_rx: clamp_i16(state.right_stick.x),
            thumb_ry: clamp_i16(state.right_stick.y),
        };
        let _ = self.target.update(&report);
    }

    fn reset(&mut self) {
        let _ = self.target.update(&XGamepad::default());
    }

    fn set_rumble_listener(&mut self, cb: Option<RumbleCallback>) {
        if let Ok(mut guard) = self.rumble_slot.lock() {
            *guard = cb;
        }
        if !self._notif_started {
            if let Ok(notif) = self.target.request_notification() {
                self._notif_started = true;
                let slot = Arc::clone(&self.rumble_slot);
                let mut last_sent = Instant::now();
                notif.spawn_thread(move |_, data| {
                    let large = data.large_motor as f32 / 255.0;
                    let small = data.small_motor as f32 / 255.0;
                    if large == 0.0 && small == 0.0 {
                        last_sent = Instant::now();
                        return;
                    }
                    if last_sent.elapsed().as_millis() < 80 {
                        return;
                    }
                    last_sent = Instant::now();
                    if let Ok(guard) = slot.lock() {
                        if let Some(func) = guard.as_ref() {
                            func(large, small);
                        }
                    }
                });
            }
        }
    }
}

pub struct VigemDs4Pad {
    target: DualShock4Wired<Arc<Client>>,
    _rumble: Option<RumbleCallback>,
}

fn dpad_value(buttons: &[ButtonName]) -> u16 {
    let up = buttons.contains(&ButtonName::DpadUp);
    let down = buttons.contains(&ButtonName::DpadDown);
    let left = buttons.contains(&ButtonName::DpadLeft);
    let right = buttons.contains(&ButtonName::DpadRight);
    match (up, down, left, right) {
        (true, false, false, false) => 0,
        (true, false, false, true) => 1,
        (false, false, false, true) => 2,
        (false, true, false, true) => 3,
        (false, true, false, false) => 4,
        (false, true, true, false) => 5,
        (false, false, true, false) => 6,
        (true, false, true, false) => 7,
        _ => 8,
    }
}

impl VirtualGamepad for VigemDs4Pad {
    fn driver_kind(&self) -> DriverKind {
        DriverKind::Vigem
    }

    fn apply_state(&mut self, state: &InputSnapshot) {
        let mut mask: u16 = dpad_value(&state.buttons);
        for btn in &state.buttons {
            mask |= match btn {
                ButtonName::South => DS4_CROSS,
                ButtonName::East => DS4_CIRCLE,
                ButtonName::West => DS4_SQUARE,
                ButtonName::North => DS4_TRIANGLE,
                ButtonName::Lb => DS4_L1,
                ButtonName::Rb => DS4_R1,
                ButtonName::Back => DS4_SHARE,
                ButtonName::Start => DS4_OPTIONS,
                ButtonName::Ls => DS4_L3,
                ButtonName::Rs => DS4_R3,
                _ => 0,
            };
        }
        let special = if state.buttons.contains(&ButtonName::Guide) {
            1
        } else {
            0
        };
        let report = DS4Report {
            thumb_lx: clamp_u8_stick(state.left_stick.x),
            thumb_ly: clamp_u8_stick(-state.left_stick.y),
            thumb_rx: clamp_u8_stick(state.right_stick.x),
            thumb_ry: clamp_u8_stick(-state.right_stick.y),
            buttons: mask,
            special,
            trigger_l: clamp_u8_trigger(state.lt),
            trigger_r: clamp_u8_trigger(state.rt),
        };
        let _ = self.target.update(&report);
    }

    fn reset(&mut self) {
        let _ = self.target.update(&DS4Report::default());
    }

    fn set_rumble_listener(&mut self, cb: Option<RumbleCallback>) {
        self._rumble = cb;
    }
}

pub fn create_vigem_pad(
    client: Arc<Client>,
    controller_type: ControllerType,
) -> Result<Box<dyn VirtualGamepad>, String> {
    match controller_type {
        ControllerType::Xbox360 => {
            let mut target = Xbox360Wired::new(client, TargetId::XBOX360_WIRED);
            target
                .plugin()
                .map_err(|e| format!("X360 plugin failed: {e:?}"))?;
            target
                .wait_ready()
                .map_err(|e| format!("X360 wait_ready failed: {e:?}"))?;
            Ok(Box::new(VigemX360Pad {
                target,
                rumble_slot: Arc::new(Mutex::new(None)),
                _notif_started: false,
            }))
        }
        ControllerType::Ds4 => {
            match crate::drivers::ds4_ex::VigemDs4ExPad::connect(Arc::clone(&client)) {
                Ok(pad) => Ok(Box::new(pad)),
                Err(ex_err) => {
                    tracing::warn!("DS4Ex unavailable ({ex_err}); falling back to standard DS4");
                    let mut target = DualShock4Wired::new(client, TargetId::DUALSHOCK4_WIRED);
                    target
                        .plugin()
                        .map_err(|e| format!("DS4 plugin failed: {e:?}"))?;
                    target
                        .wait_ready()
                        .map_err(|e| format!("DS4 wait_ready failed: {e:?}"))?;
                    Ok(Box::new(VigemDs4Pad {
                        target,
                        _rumble: None,
                    }))
                }
            }
        }
        ControllerType::Kbm => Ok(Box::new(crate::drivers::kbm::KbmDriver::new())),
    }
}
