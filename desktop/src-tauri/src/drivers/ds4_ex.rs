use std::mem;
use std::os::windows::io::AsRawHandle;
use std::ptr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use vigem_client::Client;
use winapi::shared::ntdef::HANDLE;
use winapi::um::errhandlingapi::GetLastError;
use winapi::um::handleapi::CloseHandle;
use winapi::um::ioapiset::{DeviceIoControl, GetOverlappedResult};
use winapi::um::minwinbase::OVERLAPPED;
use winapi::um::synchapi::CreateEventW;

use crate::domain::{ButtonName, DriverKind, InputSnapshot};
use crate::drivers::{RumbleCallback, VirtualGamepad};

// Official ViGEmBus v1.17+ IOCTL codes (ViGEmBusShared.h).
const IOCTL_PLUGIN_TARGET: u32 = 0x2AA004;
const IOCTL_UNPLUG_TARGET: u32 = 0x2AA008;
const IOCTL_WAIT_DEVICE_READY: u32 = 0x2AA010;
const IOCTL_DS4_SUBMIT_REPORT: u32 = 0x2AA80C;
const IOCTL_DS4_REQUEST_NOTIFICATION_RW: u32 = 0x2AE810;
const IOCTL_DS4_REQUEST_NOTIFICATION_W: u32 = 0x2AA810;
const TARGET_TYPE_DUALSHOCK4_WIRED: i32 = 2;
const DS4_VENDOR_SONY: u16 = 0x054C;
const DS4_PRODUCT_V1: u16 = 0x05C4;
const ERROR_OPERATION_ABORTED: u32 = 995;
const ERROR_IO_PENDING: u32 = 997;

// DS4 HID button flags (low 4 bits hold D-pad hat 0..8).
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
const DS4_SPECIAL_PS: u8 = 1 << 0;
const DS4_SPECIAL_TOUCHPAD: u8 = 1 << 1;

const DS4_TOUCH_MAX_X: f32 = 1919.0;
const DS4_TOUCH_MAX_Y: f32 = 941.0;

#[repr(C)]
struct PluginTarget {
    size: u32,
    serial_no: u32,
    target_type: i32,
    vendor_id: u16,
    product_id: u16,
}

#[repr(C)]
struct UnplugTarget {
    size: u32,
    serial_no: u32,
}

#[repr(C)]
struct WaitDeviceReady {
    size: u32,
    serial_no: u32,
}

#[repr(C, packed)]
#[derive(Copy, Clone, Default)]
pub struct Ds4Touch {
    pub packet_counter: u8,
    pub is_up_tracking_num1: u8,
    pub touch_data1: [u8; 3],
    pub is_up_tracking_num2: u8,
    pub touch_data2: [u8; 3],
}

#[repr(C, packed)]
#[derive(Copy, Clone)]
pub struct Ds4ReportEx {
    pub thumb_lx: u8,
    pub thumb_ly: u8,
    pub thumb_rx: u8,
    pub thumb_ry: u8,
    pub buttons: u16,
    pub special: u8,
    pub trigger_l: u8,
    pub trigger_r: u8,
    pub timestamp: u16,
    pub battery_lvl: u8,
    pub gyro_x: i16,
    pub gyro_y: i16,
    pub gyro_z: i16,
    pub accel_x: i16,
    pub accel_y: i16,
    pub accel_z: i16,
    pub unknown1: [u8; 5],
    pub battery_lvl_special: u8,
    pub unknown2: [u8; 2],
    pub touch_packets_n: u8,
    pub current_touch: Ds4Touch,
    pub previous_touch: [Ds4Touch; 2],
    // Matches trailing padding of official C union `UCHAR ReportBuffer[63]`.
    pub reserved: [u8; 3],
}

impl Default for Ds4ReportEx {
    fn default() -> Self {
        Self {
            thumb_lx: 0x80,
            thumb_ly: 0x80,
            thumb_rx: 0x80,
            thumb_ry: 0x80,
            buttons: 0x08,
            special: 0,
            trigger_l: 0,
            trigger_r: 0,
            timestamp: 0,
            battery_lvl: 0xFF,
            gyro_x: 0,
            gyro_y: 0,
            gyro_z: 0,
            accel_x: 0,
            accel_y: 0,
            accel_z: 8192,
            unknown1: [0; 5],
            battery_lvl_special: 0x10,
            unknown2: [0; 2],
            touch_packets_n: 0,
            current_touch: Ds4Touch {
                is_up_tracking_num1: 0x80,
                is_up_tracking_num2: 0x80,
                ..Ds4Touch::default()
            },
            previous_touch: [Ds4Touch {
                is_up_tracking_num1: 0x80,
                is_up_tracking_num2: 0x80,
                ..Ds4Touch::default()
            }; 2],
            reserved: [0; 3],
        }
    }
}

#[repr(C, packed)]
#[derive(Copy, Clone)]
pub struct Ds4SubmitReportEx {
    pub size: u32,
    pub serial_no: u32,
    pub report: Ds4ReportEx,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct Ds4OutputReport {
    small_motor: u8,
    large_motor: u8,
    lightbar_r: u8,
    lightbar_g: u8,
    lightbar_b: u8,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct Ds4RequestNotification {
    size: u32,
    serial_no: u32,
    report: Ds4OutputReport,
}

fn clamp_u8_stick(val: f32) -> u8 {
    (((val.clamp(-1.0, 1.0) + 1.0) * 0.5) * 255.0).round() as u8
}

fn clamp_u8_trigger(val: f32) -> u8 {
    (val.clamp(0.0, 1.0) * 255.0).round() as u8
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

fn encode_touch(active: bool, x_norm: f32, y_norm: f32, tracking_id: u8, counter: u8) -> Ds4Touch {
    if !active {
        return Ds4Touch {
            packet_counter: counter,
            is_up_tracking_num1: 0x80 | (tracking_id & 0x7F),
            touch_data1: [0; 3],
            is_up_tracking_num2: 0x80,
            touch_data2: [0; 3],
        };
    }
    let x = (x_norm.clamp(0.0, 1.0) * DS4_TOUCH_MAX_X).round() as u16;
    let y = (y_norm.clamp(0.0, 1.0) * DS4_TOUCH_MAX_Y).round() as u16;
    Ds4Touch {
        packet_counter: counter,
        is_up_tracking_num1: tracking_id & 0x7F,
        touch_data1: [
            (x & 0xFF) as u8,
            (((x >> 8) & 0x0F) as u8) | (((y & 0x0F) as u8) << 4),
            ((y >> 4) & 0xFF) as u8,
        ],
        is_up_tracking_num2: 0x80,
        touch_data2: [0; 3],
    }
}

unsafe fn sync_ioctl<T>(device: HANDLE, event: HANDLE, code: u32, payload: &mut T) -> Result<(), u32> {
    let mut transferred = 0u32;
    let mut overlapped: OVERLAPPED = mem::zeroed();
    overlapped.hEvent = event;
    let ok = DeviceIoControl(
        device,
        code,
        payload as *mut T as *mut _,
        mem::size_of::<T>() as u32,
        ptr::null_mut(),
        0,
        &mut transferred,
        &mut overlapped,
    );
    if ok == 0 {
        let err = GetLastError();
        if err != ERROR_IO_PENDING {
            return Err(err);
        }
    }
    if GetOverlappedResult(device, &mut overlapped, &mut transferred, 1) == 0 {
        return Err(GetLastError());
    }
    Ok(())
}

unsafe fn sync_ioctl_rw<T>(device: HANDLE, event: HANDLE, code: u32, payload: &mut T) -> Result<(), u32> {
    let mut transferred = 0u32;
    let mut overlapped: OVERLAPPED = mem::zeroed();
    overlapped.hEvent = event;
    let ok = DeviceIoControl(
        device,
        code,
        payload as *mut T as *mut _,
        mem::size_of::<T>() as u32,
        payload as *mut T as *mut _,
        mem::size_of::<T>() as u32,
        &mut transferred,
        &mut overlapped,
    );
    if ok == 0 {
        let err = GetLastError();
        if err != ERROR_IO_PENDING {
            return Err(err);
        }
    }
    if GetOverlappedResult(device, &mut overlapped, &mut transferred, 1) == 0 {
        return Err(GetLastError());
    }
    Ok(())
}

/// Extended Sony DualShock 4 virtual target supporting 6-axis gyro/accel,
/// touchpad coordinates/click, and rumble notifications via ViGEmBus v1.17+ ABI.
pub struct VigemDs4ExPad {
    client: Arc<Client>,
    event: HANDLE,
    serial_no: u32,
    touch_counter: u8,
    tracking_id: u8,
    was_touching: bool,
    timestamp: u16,
    rumble_slot: Arc<Mutex<Option<RumbleCallback>>>,
    stop_flag: Arc<AtomicBool>,
    notif_started: bool,
}

unsafe impl Send for VigemDs4ExPad {}

impl VigemDs4ExPad {
    pub fn connect(client: Arc<Client>) -> Result<Self, String> {
        let device = client.as_raw_handle() as HANDLE;
        let event = unsafe { CreateEventW(ptr::null_mut(), 0, 0, ptr::null()) };
        if event.is_null() {
            return Err("Failed creating Win32 event for DS4 target".into());
        }

        let mut serial_no = 1u32;
        let mut plugged = false;
        while serial_no < u16::MAX as u32 {
            let mut plugin = PluginTarget {
                size: mem::size_of::<PluginTarget>() as u32,
                serial_no,
                target_type: TARGET_TYPE_DUALSHOCK4_WIRED,
                vendor_id: DS4_VENDOR_SONY,
                product_id: DS4_PRODUCT_V1,
            };
            if unsafe { sync_ioctl(device, event, IOCTL_PLUGIN_TARGET, &mut plugin) }.is_ok() {
                plugged = true;
                break;
            }
            serial_no += 1;
        }
        if !plugged {
            unsafe { CloseHandle(event) };
            return Err("No free ViGEmBus slot for DS4".into());
        }

        let mut wait = WaitDeviceReady {
            size: mem::size_of::<WaitDeviceReady>() as u32,
            serial_no,
        };
        if let Err(err) = unsafe { sync_ioctl(device, event, IOCTL_WAIT_DEVICE_READY, &mut wait) } {
            let mut unplug = UnplugTarget {
                size: mem::size_of::<UnplugTarget>() as u32,
                serial_no,
            };
            let _ = unsafe { sync_ioctl(device, event, IOCTL_UNPLUG_TARGET, &mut unplug) };
            unsafe { CloseHandle(event) };
            return Err(format!("DS4 wait_ready failed (winerr {err})"));
        }

        Ok(Self {
            client,
            event,
            serial_no,
            touch_counter: 0,
            tracking_id: 1,
            was_touching: false,
            timestamp: 0,
            rumble_slot: Arc::new(Mutex::new(None)),
            stop_flag: Arc::new(AtomicBool::new(false)),
            notif_started: false,
        })
    }

    /// Submits a 63-byte extended DS4 report (IOCTL_DS4_SUBMIT_REPORT routes by Size).
    /// Note: ViGEmBus returns winerr 259 (STATUS_NO_MORE_ENTRIES) briefly after wait_ready
    /// until Windows queues the first HID interrupt-IN read IRP on the new virtual PDO.
    pub fn submit_report(&mut self, report: Ds4ReportEx) -> Result<(), u32> {
        let mut pkt = Ds4SubmitReportEx {
            size: mem::size_of::<Ds4SubmitReportEx>() as u32,
            serial_no: self.serial_no,
            report,
        };
        let device = self.client.as_raw_handle() as HANDLE;
        unsafe { sync_ioctl(device, self.event, IOCTL_DS4_SUBMIT_REPORT, &mut pkt) }
    }
}

impl VirtualGamepad for VigemDs4ExPad {
    fn driver_kind(&self) -> DriverKind {
        DriverKind::Vigem
    }

    fn apply_state(&mut self, state: &InputSnapshot) {
        let mut mask = dpad_value(&state.buttons);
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
        let mut special = 0u8;
        if state.buttons.contains(&ButtonName::Guide) {
            special |= DS4_SPECIAL_PS;
        }
        let mut report = Ds4ReportEx::default();
        report.thumb_lx = clamp_u8_stick(state.left_stick.x);
        report.thumb_ly = clamp_u8_stick(-state.left_stick.y);
        report.thumb_rx = clamp_u8_stick(state.right_stick.x);
        report.thumb_ry = clamp_u8_stick(-state.right_stick.y);
        report.buttons = mask;
        report.special = special;
        report.trigger_l = clamp_u8_trigger(state.lt);
        report.trigger_r = clamp_u8_trigger(state.rt);
        self.timestamp = self.timestamp.wrapping_add(16);
        report.timestamp = self.timestamp;

        if let Some([gx, gy, gz]) = state.gyro {
            report.gyro_x = (gx.clamp(-2000.0, 2000.0) * 16.0).round() as i16;
            report.gyro_y = (gy.clamp(-2000.0, 2000.0) * 16.0).round() as i16;
            report.gyro_z = (gz.clamp(-2000.0, 2000.0) * 16.0).round() as i16;
        }
        if let Some([ax, ay, az]) = state.accel {
            report.accel_x = (ax.clamp(-4.0, 4.0) * 8192.0).round() as i16;
            report.accel_y = (ay.clamp(-4.0, 4.0) * 8192.0).round() as i16;
            report.accel_z = (az.clamp(-4.0, 4.0) * 8192.0).round() as i16;
        }
        if let Some(ref touch) = state.touch {
            if touch.click {
                report.special |= DS4_SPECIAL_TOUCHPAD;
            }
            if touch.active && !self.was_touching {
                self.tracking_id = self.tracking_id.wrapping_add(1) & 0x7F;
            }
            self.was_touching = touch.active;
            self.touch_counter = self.touch_counter.wrapping_add(1);
            report.touch_packets_n = 1;
            report.current_touch = encode_touch(
                touch.active,
                touch.x,
                touch.y,
                self.tracking_id,
                self.touch_counter,
            );
        } else if self.was_touching {
            self.was_touching = false;
            self.touch_counter = self.touch_counter.wrapping_add(1);
            report.touch_packets_n = 1;
            report.current_touch = encode_touch(false, 0.0, 0.0, self.tracking_id, self.touch_counter);
        }

        let _ = self.submit_report(report);
    }

    fn reset(&mut self) {
        let _ = self.submit_report(Ds4ReportEx::default());
    }

    fn set_rumble_listener(&mut self, cb: Option<RumbleCallback>) {
        if let Ok(mut guard) = self.rumble_slot.lock() {
            *guard = cb;
        }
        if self.notif_started {
            return;
        }
        let Ok(cloned) = self.client.try_clone() else {
            return;
        };
        let notif_ev = unsafe { CreateEventW(ptr::null_mut(), 0, 0, ptr::null()) };
        if notif_ev.is_null() {
            return;
        }
        self.notif_started = true;

        let serial = self.serial_no;
        let stop = Arc::clone(&self.stop_flag);
        let slot = Arc::clone(&self.rumble_slot);
        let ev_addr = notif_ev as usize;
        std::thread::spawn(move || {
            let device = cloned.as_raw_handle() as HANDLE;
            let ev = ev_addr as HANDLE;
            let mut ioctl_code = IOCTL_DS4_REQUEST_NOTIFICATION_RW;
            let mut last_sent = Instant::now();
            while !stop.load(Ordering::Relaxed) {
                let mut req = Box::new(Ds4RequestNotification {
                    size: mem::size_of::<Ds4RequestNotification>() as u32,
                    serial_no: serial,
                    report: Ds4OutputReport::default(),
                });
                match unsafe { sync_ioctl_rw(device, ev, ioctl_code, req.as_mut()) } {
                    Ok(()) => {
                        let large = req.report.large_motor as f32 / 255.0;
                        let small = req.report.small_motor as f32 / 255.0;
                        if large == 0.0 && small == 0.0 {
                            last_sent = Instant::now();
                            continue;
                        }
                        if last_sent.elapsed().as_millis() < 80 {
                            continue;
                        }
                        last_sent = Instant::now();
                        if let Ok(guard) = slot.lock() {
                            if let Some(func) = guard.as_ref() {
                                func(large, small);
                            }
                        }
                    }
                    Err(code) if code == ERROR_OPERATION_ABORTED => break,
                    Err(_) if ioctl_code == IOCTL_DS4_REQUEST_NOTIFICATION_RW => {
                        ioctl_code = IOCTL_DS4_REQUEST_NOTIFICATION_W;
                    }
                    Err(_) => break,
                }
            }
            unsafe { CloseHandle(ev) };
        });
    }
}

impl Drop for VigemDs4ExPad {
    fn drop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        let device = self.client.as_raw_handle() as HANDLE;
        // Unplugging wakes ViGEmBus's pending DS4 notification IRP without disturbing sibling pads.
        let mut unplug = UnplugTarget {
            size: mem::size_of::<UnplugTarget>() as u32,
            serial_no: self.serial_no,
        };
        let _ = unsafe { sync_ioctl(device, self.event, IOCTL_UNPLUG_TARGET, &mut unplug) };
        unsafe { CloseHandle(self.event) };
    }
}
