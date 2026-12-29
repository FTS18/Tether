pub mod anticheat;
pub mod devices;
pub mod interception;
pub mod keymap;

use std::collections::HashMap;
use std::mem;
use std::ptr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};

use once_cell::sync::OnceCell;
use serde::Serialize;
use tracing::{info, warn};
use winapi::shared::minwindef::{LPARAM, LRESULT, UINT, WPARAM};
use winapi::shared::windef::HWND;
use winapi::um::libloaderapi::GetModuleHandleW;
use winapi::um::winuser::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
    GetRawInputData, RegisterClassW, RegisterRawInputDevices, TranslateMessage,
    HRAWINPUT, HWND_MESSAGE, MSG, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT,
    RIDEV_INPUTSINK, RIM_TYPEKEYBOARD, RI_KEY_BREAK, WM_INPUT, WNDCLASSW,
};

use crate::domain::ControllerType;
use crate::kbd_splitter::devices::{enumerate_keyboards, is_interception_available, KeyboardDeviceInfo};
use crate::kbd_splitter::interception::{
    hwid_match_score, invalidate_hwid_cache, try_spawn_interception_loop,
};
use crate::kbd_splitter::keymap::{is_mapped_game_vk, KeyboardState};
use crate::slots::SlotManager;

pub const PANIC_HOTKEY_LABEL: &str = "Ctrl+Alt+Shift+K";

pub type SplitterChangeCallback = Arc<dyn Fn() + Send + Sync + 'static>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardAssignment {
    pub device_id: String,
    pub device_name: String,
    pub slot: u8,
    pub controller_type: ControllerType,
    pub client_id: String,
    pub seq: i64,
    pub interception_matched: bool,
    #[serde(skip_serializing)]
    pub interception_device_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitterStatus {
    pub mode: String,
    pub blocking_available: bool,
    pub blocking_active: bool,
    pub panic_hotkey: String,
    pub identify_armed: bool,
    pub last_identified_id: Option<String>,
    pub devices: Vec<KeyboardDeviceInfo>,
    pub assignments: Vec<KeyboardAssignment>,
}

struct SplitterInner {
    identify_armed: bool,
    last_identified_id: Option<String>,
    devices: Vec<KeyboardDeviceInfo>,
    assignments: HashMap<usize, KeyboardAssignment>,
    states: HashMap<usize, KeyboardState>,
    // Track per-device modifiers so Ctrl on KBD #1 + K on KBD #2 never fires panic unlock.
    interception_mods: HashMap<i32, KeyboardState>,
    raw_mods: HashMap<usize, KeyboardState>,
}

pub struct KeyboardSplitterManager {
    inner: RwLock<SplitterInner>,
    slots: Arc<SlotManager>,
    on_change: RwLock<Option<SplitterChangeCallback>>,
    started: AtomicBool,
    stop_flag: Arc<AtomicBool>,
    blocking_available: bool,
    blocking_active: AtomicBool,
}

static GLOBAL_MGR: OnceCell<Arc<KeyboardSplitterManager>> = OnceCell::new();

impl KeyboardSplitterManager {
    pub fn new(slots: Arc<SlotManager>) -> Arc<Self> {
        let mgr = Arc::new(Self {
            inner: RwLock::new(SplitterInner {
                identify_armed: false,
                last_identified_id: None,
                devices: enumerate_keyboards(),
                assignments: HashMap::new(),
                states: HashMap::new(),
                interception_mods: HashMap::new(),
                raw_mods: HashMap::new(),
            }),
            slots,
            on_change: RwLock::new(None),
            started: AtomicBool::new(false),
            stop_flag: Arc::new(AtomicBool::new(false)),
            blocking_available: is_interception_available(),
            blocking_active: AtomicBool::new(false),
        });
        let _ = GLOBAL_MGR.set(Arc::clone(&mgr));
        mgr
    }

    pub fn set_change_notifier(&self, cb: Option<SplitterChangeCallback>) {
        if let Ok(mut guard) = self.on_change.write() {
            *guard = cb;
        }
    }

    fn emit_change(&self) {
        if let Ok(guard) = self.on_change.read() {
            if let Some(cb) = guard.as_ref() {
                cb();
            }
        }
    }

    pub fn blocking_installed(&self) -> bool {
        self.blocking_available || self.blocking_active.load(Ordering::Relaxed)
    }

    pub fn start_listener(self: &Arc<Self>) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        let interception_ok =
            try_spawn_interception_loop(Arc::clone(self), Arc::clone(&self.stop_flag));
        self.blocking_active.store(interception_ok, Ordering::Relaxed);
        std::thread::Builder::new()
            .name("tether-rawinput".into())
            .spawn(move || unsafe { run_message_loop() })
            .ok();
    }

    pub fn status(&self) -> SplitterStatus {
        let devices = enumerate_keyboards();
        let active = self.blocking_active.load(Ordering::Relaxed);
        if let Ok(mut g) = self.inner.write() {
            g.devices = devices.clone();
            let mut assignments: Vec<KeyboardAssignment> = g.assignments.values().cloned().collect();
            assignments.sort_by_key(|a| a.slot);
            return SplitterStatus {
                mode: if active {
                    "interception_blocking".to_string()
                } else {
                    "raw_input".to_string()
                },
                blocking_available: self.blocking_available,
                blocking_active: active,
                panic_hotkey: PANIC_HOTKEY_LABEL.to_string(),
                identify_armed: g.identify_armed,
                last_identified_id: g.last_identified_id.clone(),
                devices,
                assignments,
            };
        }
        SplitterStatus {
            mode: "raw_input".to_string(),
            blocking_available: self.blocking_available,
            blocking_active: active,
            panic_hotkey: PANIC_HOTKEY_LABEL.to_string(),
            identify_armed: false,
            last_identified_id: None,
            devices,
            assignments: Vec::new(),
        }
    }

    pub fn arm_identify(&self) {
        invalidate_hwid_cache();
        if let Ok(mut g) = self.inner.write() {
            g.devices = enumerate_keyboards();
            g.identify_armed = true;
            g.last_identified_id = None;
        }
    }

    pub fn assign_device(
        &self,
        device_id: &str,
        slot: u8,
        controller_type: ControllerType,
    ) -> Result<KeyboardAssignment, String> {
        invalidate_hwid_cache();
        let devices = enumerate_keyboards();
        let dev = devices
            .iter()
            .find(|d| d.id == device_id)
            .cloned()
            .ok_or_else(|| "Keyboard device not found. Click Refresh and try again.".to_string())?;

        // Re-assigning the same keyboard to the same slot & type keeps its ViGEm pad alive.
        if let Ok(mut g) = self.inner.write() {
            g.last_identified_id = None;
            g.identify_armed = false;
            if let Some(existing) = g.assignments.get(&dev.raw_handle).cloned() {
                if existing.slot == slot && existing.controller_type == controller_type {
                    g.devices = devices;
                    return Ok(existing);
                }
            }
        }

        // Evict any prior assignment on this keyboard handle OR already occupying the target slot.
        self.unassign_handle(dev.raw_handle);
        let evicted_handle = self.inner.read().ok().and_then(|g| {
            g.assignments
                .iter()
                .find(|(_, a)| a.slot == slot)
                .map(|(h, _)| *h)
        });
        if let Some(h) = evicted_handle {
            self.unassign_handle(h);
        }

        let client_id = format!("kbd-{}", dev.raw_handle);
        let profile_id = match controller_type {
            ControllerType::Ds4 => "ds4-standard",
            ControllerType::Kbm => "minecraft-java-kbm",
            ControllerType::Xbox360 => "xbox-standard",
        };
        let claimed = self.slots.claim_slot(
            &client_id,
            &dev.name,
            profile_id,
            controller_type,
            Some(slot),
            false,
        )?;

        let assignment = KeyboardAssignment {
            device_id: dev.id.clone(),
            device_name: dev.name.clone(),
            slot: claimed.slot,
            controller_type,
            client_id,
            seq: 0,
            interception_matched: false,
            interception_device_id: None,
        };
        if let Ok(mut g) = self.inner.write() {
            g.devices = devices;
            g.states.insert(dev.raw_handle, KeyboardState::default());
            g.assignments.insert(dev.raw_handle, assignment.clone());
            g.last_identified_id = None;
            g.identify_armed = false;
        }
        info!("Keyboard '{}' mapped to slot P{}", dev.name, claimed.slot);
        Ok(assignment)
    }

    pub fn unassign_device(&self, device_id: &str) {
        let handle = self.inner.read().ok().and_then(|g| {
            g.assignments
                .iter()
                .find(|(_, a)| a.device_id == device_id)
                .map(|(h, _)| *h)
        });
        if let Some(h) = handle {
            self.unassign_handle(h);
        }
    }

    /// Keeps splitter assignments synced when a seat is released from Controller Seats.
    pub fn on_slot_released(&self, slot: u8) {
        if let Ok(mut g) = self.inner.write() {
            let handles: Vec<usize> = g
                .assignments
                .iter()
                .filter(|(_, a)| a.slot == slot)
                .map(|(h, _)| *h)
                .collect();
            for h in handles {
                g.states.remove(&h);
                g.assignments.remove(&h);
            }
        }
    }

    pub fn on_slots_swapped(&self, slot_a: u8, slot_b: u8) {
        if let Ok(mut g) = self.inner.write() {
            for a in g.assignments.values_mut() {
                if a.slot == slot_a {
                    a.slot = slot_b;
                } else if a.slot == slot_b {
                    a.slot = slot_a;
                }
            }
        }
    }

    pub fn on_slot_type_changed(&self, slot: u8, controller_type: ControllerType) {
        if let Ok(mut g) = self.inner.write() {
            for a in g.assignments.values_mut() {
                if a.slot == slot {
                    a.controller_type = controller_type;
                }
            }
        }
    }

    fn unassign_handle(&self, handle: usize) {
        let removed = self.inner.write().ok().and_then(|mut g| {
            g.states.remove(&handle);
            g.raw_mods.remove(&handle);
            let item = g.assignments.remove(&handle);
            if let Some(ref a) = item {
                if let Some(dev_id) = a.interception_device_id {
                    g.interception_mods.remove(&dev_id);
                }
            }
            item
        });
        if let Some(a) = removed {
            let _ = self.slots.release_slot(a.slot);
        }
    }

    pub fn unlock_all(&self) {
        self.stop_flag.store(false, Ordering::Relaxed);
        let released: Vec<u8> = if let Ok(mut g) = self.inner.write() {
            g.identify_armed = false;
            g.last_identified_id = None;
            g.states.clear();
            g.interception_mods.clear();
            g.raw_mods.clear();
            g.assignments.drain().map(|(_, a)| a.slot).collect()
        } else {
            Vec::new()
        };
        for slot in released {
            let _ = self.slots.release_slot(slot);
        }
        warn!("Keyboard splitter released all mapped keyboards");
        self.emit_change();
    }

    pub fn shutdown(&self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        self.unlock_all();
    }

    /// Processes a stroke from the optional Interception kernel loop.
    /// Returns `true` only when the key belongs to a mapped keyboard AND is a mapped game key.
    pub fn handle_interception_key(&self, interception_dev: i32, hwid: &str, vk: u16, down: bool) -> bool {
        let panic = if let Ok(mut g) = self.inner.write() {
            let ks = g.interception_mods.entry(interception_dev).or_default();
            ks.set_key(vk, down);
            ks.is_panic_combo()
        } else {
            false
        };
        if panic {
            self.unlock_all();
            return false;
        }

        if down {
            if let Ok(mut g) = self.inner.write() {
                if g.identify_armed {
                    let best = g
                        .devices
                        .iter()
                        .map(|d| (d, hwid_match_score(&d.id, hwid)))
                        .filter(|(_, score)| *score > 0)
                        .max_by_key(|(_, score)| *score)
                        .map(|(d, _)| d.id.clone());
                    if let Some(id) = best {
                        g.last_identified_id = Some(id);
                        g.identify_armed = false;
                    }
                }
            }
        }

        let matched_handle = if let Ok(mut g) = self.inner.write() {
            // Prefer an exact bound Interception device ID; otherwise pick the highest-scoring HWID.
            let direct = g
                .assignments
                .iter()
                .find(|(_, a)| a.interception_device_id == Some(interception_dev))
                .map(|(h, _)| *h);
            if let Some(h) = direct {
                Some(h)
            } else {
                let best = g
                    .assignments
                    .iter()
                    .filter(|(_, a)| a.interception_device_id.is_none())
                    .map(|(h, a)| (*h, hwid_match_score(&a.device_id, hwid)))
                    .filter(|(_, score)| *score > 0)
                    .max_by_key(|(_, score)| *score)
                    .map(|(h, _)| h);
                if let Some(h) = best {
                    if let Some(a) = g.assignments.get_mut(&h) {
                        a.interception_device_id = Some(interception_dev);
                        a.interception_matched = true;
                    }
                }
                best
            }
        } else {
            None
        };

        let Some(handle) = matched_handle else {
            return false;
        };

        if !is_mapped_game_vk(vk) {
            return false;
        }
        self.emit_for_handle(handle, vk, down);
        true
    }

    fn handle_raw_key(&self, handle: usize, vk: u16, down: bool) {
        if vk == 0 || vk == 0xFF {
            return;
        }
        let panic = if let Ok(mut g) = self.inner.write() {
            let ks = g.raw_mods.entry(handle).or_default();
            ks.set_key(vk, down);
            ks.is_panic_combo()
        } else {
            false
        };
        if panic {
            self.unlock_all();
            return;
        }

        if let Ok(mut g) = self.inner.write() {
            if g.identify_armed && down {
                if let Some(dev) = g.devices.iter().find(|d| d.raw_handle == handle) {
                    g.last_identified_id = Some(dev.id.clone());
                    g.identify_armed = false;
                } else {
                    g.devices = enumerate_keyboards();
                    if let Some(dev) = g.devices.iter().find(|d| d.raw_handle == handle) {
                        g.last_identified_id = Some(dev.id.clone());
                        g.identify_armed = false;
                    }
                }
            }
        }

        // When Interception blocking is active, emission happens in the kernel loop to avoid double seq.
        if self.blocking_active.load(Ordering::Relaxed) {
            return;
        }
        if !is_mapped_game_vk(vk) {
            return;
        }
        self.emit_for_handle(handle, vk, down);
    }

    fn emit_for_handle(&self, handle: usize, vk: u16, down: bool) {
        let maybe_emit = {
            let Ok(mut g) = self.inner.write() else {
                return;
            };
            if !g.assignments.contains_key(&handle) {
                return;
            }
            let changed = g.states.entry(handle).or_default().set_key(vk, down);
            if !changed {
                return;
            }
            let snap = g.states.get(&handle).map(|s| s.to_snapshot());
            let assignment = g.assignments.get_mut(&handle).map(|a| {
                a.seq = a.seq.saturating_add(1);
                (a.slot, a.client_id.clone(), a.seq)
            });
            snap.zip(assignment)
        };

        if let Some((snap, (slot, cid, seq))) = maybe_emit {
            self.slots.apply_input(slot, &cid, seq, &snap);
        }
    }
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: UINT,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg == WM_INPUT {
        let mut size = 0u32;
        let header_size = mem::size_of::<RAWINPUTHEADER>() as u32;
        GetRawInputData(
            lparam as HRAWINPUT,
            RID_INPUT,
            ptr::null_mut(),
            &mut size,
            header_size,
        );
        if size > 0 && size <= 512 {
            let mut buf = vec![0u8; size as usize];
            let read = GetRawInputData(
                lparam as HRAWINPUT,
                RID_INPUT,
                buf.as_mut_ptr() as *mut _,
                &mut size,
                header_size,
            );
            if read == size {
                let raw = &*(buf.as_ptr() as *const RAWINPUT);
                if raw.header.dwType == RIM_TYPEKEYBOARD {
                    let kbd = raw.data.keyboard();
                    let down = (kbd.Flags & RI_KEY_BREAK as u16) == 0;
                    if let Some(mgr) = GLOBAL_MGR.get() {
                        mgr.handle_raw_key(raw.header.hDevice as usize, kbd.VKey, down);
                    }
                }
            }
        }
        // Per Win32 docs, WM_INPUT must still pass to DefWindowProcW for OS buffer cleanup.
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

unsafe fn run_message_loop() {
    let class_name: Vec<u16> = "TetherRawInputClass\0".encode_utf16().collect();
    let hinst = GetModuleHandleW(ptr::null());
    let wc = WNDCLASSW {
        style: 0,
        lpfnWndProc: Some(wnd_proc),
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: hinst,
        hIcon: ptr::null_mut(),
        hCursor: ptr::null_mut(),
        hbrBackground: ptr::null_mut(),
        lpszMenuName: ptr::null(),
        lpszClassName: class_name.as_ptr(),
    };
    RegisterClassW(&wc);
    let hwnd = CreateWindowExW(
        0,
        class_name.as_ptr(),
        class_name.as_ptr(),
        0,
        0,
        0,
        0,
        0,
        HWND_MESSAGE,
        ptr::null_mut(),
        hinst,
        ptr::null_mut(),
    );
    if hwnd.is_null() {
        return;
    }

    let rid = RAWINPUTDEVICE {
        usUsagePage: 0x01,
        usUsage: 0x06,
        dwFlags: RIDEV_INPUTSINK,
        hwndTarget: hwnd,
    };
    if RegisterRawInputDevices(&rid, 1, mem::size_of::<RAWINPUTDEVICE>() as u32) == 0 {
        DestroyWindow(hwnd);
        return;
    }

    let mut msg: MSG = mem::zeroed();
    while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    DestroyWindow(hwnd);
}
