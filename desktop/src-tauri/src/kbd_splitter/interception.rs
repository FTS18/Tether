use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tracing::{info, warn};
use winapi::shared::minwindef::{FARPROC, HMODULE};
use winapi::um::libloaderapi::{FreeLibrary, GetProcAddress, LoadLibraryW};
use winapi::um::winuser::{MapVirtualKeyW, MAPVK_VSC_TO_VK_EX};

use crate::kbd_splitter::KeyboardSplitterManager;

const INTERCEPTION_FILTER_KEY_ALL: u16 = 0xFFFF;
const INTERCEPTION_KEY_UP: u16 = 0x01;
const INTERCEPTION_KEY_E0: u16 = 0x02;
// sizeof(InterceptionMouseStroke) is 20 bytes; interception_receive/send read full stroke slots.
const STROKE_BYTES: usize = 20;

static HWID_CACHE_GEN: AtomicU64 = AtomicU64::new(1);

pub fn invalidate_hwid_cache() {
    HWID_CACHE_GEN.fetch_add(1, Ordering::Relaxed);
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct InterceptionKeyStroke {
    code: u16,
    state: u16,
    information: u32,
}

type CreateContextFn = unsafe extern "C" fn() -> *mut c_void;
type DestroyContextFn = unsafe extern "C" fn(*mut c_void);
type IsKeyboardFn = unsafe extern "C" fn(i32) -> i32;
type SetFilterFn = unsafe extern "C" fn(*mut c_void, IsKeyboardFn, u16);
type WaitWithTimeoutFn = unsafe extern "C" fn(*mut c_void, u32) -> i32;
type ReceiveFn = unsafe extern "C" fn(*mut c_void, i32, *mut u8, u32) -> i32;
type SendFn = unsafe extern "C" fn(*mut c_void, i32, *const u8, u32) -> i32;
type GetHardwareIdFn = unsafe extern "C" fn(*mut c_void, i32, *mut c_void, u32) -> u32;

struct InterceptionApi {
    module: HMODULE,
    create_context: CreateContextFn,
    destroy_context: DestroyContextFn,
    is_keyboard: IsKeyboardFn,
    set_filter: SetFilterFn,
    wait_with_timeout: WaitWithTimeoutFn,
    receive: ReceiveFn,
    send: SendFn,
    get_hardware_id: GetHardwareIdFn,
}

unsafe impl Send for InterceptionApi {}

impl Drop for InterceptionApi {
    fn drop(&mut self) {
        if !self.module.is_null() {
            unsafe { FreeLibrary(self.module) };
        }
    }
}

unsafe fn sym<T>(module: HMODULE, name: &[u8]) -> Option<T> {
    let p: FARPROC = GetProcAddress(module, name.as_ptr() as *const i8);
    if p.is_null() {
        return None;
    }
    Some(std::mem::transmute_copy(&p))
}

/// Resolves candidate paths for `interception.dll` (next to exe, `%APPDATA%\Tether`, or System32).
pub fn interception_dll_candidates() -> Vec<std::path::PathBuf> {
    let mut paths = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join("interception.dll"));
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        paths.push(
            std::path::PathBuf::from(appdata)
                .join("Tether")
                .join("interception.dll"),
        );
    }
    paths.push(std::path::PathBuf::from("interception.dll"));
    paths
}

fn load_interception_module() -> HMODULE {
    for path in interception_dll_candidates() {
        let wide: Vec<u16> = path
            .to_string_lossy()
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let handle = unsafe { LoadLibraryW(wide.as_ptr()) };
        if !handle.is_null() {
            return handle;
        }
    }
    std::ptr::null_mut()
}

pub fn has_interception_dll() -> bool {
    let handle = load_interception_module();
    if handle.is_null() {
        return false;
    }
    unsafe { FreeLibrary(handle) };
    true
}

impl InterceptionApi {
    fn load() -> Option<Self> {
        let module = load_interception_module();
        if module.is_null() {
            return None;
        }
        unsafe {
            let api = (|| -> Option<Self> {
                Some(Self {
                    module,
                    create_context: sym(module, b"interception_create_context\0")?,
                    destroy_context: sym(module, b"interception_destroy_context\0")?,
                    is_keyboard: sym(module, b"interception_is_keyboard\0")?,
                    set_filter: sym(module, b"interception_set_filter\0")?,
                    wait_with_timeout: sym(module, b"interception_wait_with_timeout\0")?,
                    receive: sym(module, b"interception_receive\0")?,
                    send: sym(module, b"interception_send\0")?,
                    get_hardware_id: sym(module, b"interception_get_hardware_id\0")?,
                })
            })();
            if api.is_none() {
                FreeLibrary(module);
            }
            api
        }
    }
}

fn strip_rev_tokens(segment: &str) -> String {
    segment
        .split('&')
        .filter(|part| !part.starts_with("rev_"))
        .collect::<Vec<_>>()
        .join("&")
}

pub fn normalize_hwid_token(raw: &str) -> String {
    let lower = raw.to_lowercase();
    lower
        .trim_start_matches(r"\\?\")
        .split("#{")
        .next()
        .unwrap_or(&lower)
        .replace('#', "\\")
}

fn canonical_parts(raw: &str) -> (String, String, String) {
    let norm = normalize_hwid_token(raw);
    let mut parts = norm.split('\\');
    let bus = parts.next().unwrap_or("").to_string();
    let dev = strip_rev_tokens(parts.next().unwrap_or(""));
    let inst = parts.next().unwrap_or("").to_string();
    (bus, dev, inst)
}

/// Scores how specifically a Raw Input device path matches an Interception multi-string HWID.
/// Distinct instance IDs for identical VID/PID USB keyboards score 0 so they never collide.
pub fn hwid_match_score(raw_input_id: &str, interception_hwid: &str) -> u8 {
    let raw_norm = normalize_hwid_token(raw_input_id);
    if raw_norm.is_empty() {
        return 0;
    }
    let (raw_bus, raw_dev, raw_inst) = canonical_parts(raw_input_id);
    let mut best = 0u8;

    for entry in interception_hwid.split('\0').map(str::trim).filter(|s| !s.is_empty()) {
        let ent_norm = normalize_hwid_token(entry);
        let (ent_bus, ent_dev, ent_inst) = canonical_parts(entry);

        if raw_norm == ent_norm {
            return 100;
        }
        // Two keyboards sharing bus\dev with different explicit instance segments are distinct.
        if !raw_inst.is_empty() && !ent_inst.is_empty() && raw_inst != ent_inst {
            continue;
        }
        if raw_bus == ent_bus && raw_dev == ent_dev && !raw_dev.is_empty() {
            if !raw_inst.is_empty() && raw_inst == ent_inst {
                best = best.max(95);
            } else {
                best = best.max(60);
            }
            continue;
        }
        if !raw_dev.is_empty() && raw_dev.contains("vid_") && raw_dev == ent_dev {
            best = best.max(40);
            continue;
        }
        if !raw_dev.is_empty() && raw_dev == ent_dev && raw_dev.len() >= 6 {
            best = best.max(35);
        }
    }
    best
}

pub fn hwid_matches_device(raw_input_id: &str, interception_hwid: &str) -> bool {
    hwid_match_score(raw_input_id, interception_hwid) > 0
}

pub fn scancode_to_vk(code: u16, state: u16) -> u16 {
    let extended = (state & INTERCEPTION_KEY_E0) != 0;
    let sc = if extended { 0xE000u32 | (code as u32) } else { code as u32 };
    let vk = unsafe { MapVirtualKeyW(sc, MAPVK_VSC_TO_VK_EX) } as u16;
    if vk != 0 {
        return vk;
    }
    unsafe { MapVirtualKeyW(code as u32, MAPVK_VSC_TO_VK_EX) as u16 }
}

/// Starts the optional Interception kernel-driver loop when installed.
/// Returns `true` only if both `interception.dll` and a live kernel context succeeded.
pub fn try_spawn_interception_loop(
    mgr: Arc<KeyboardSplitterManager>,
    stop: Arc<AtomicBool>,
) -> bool {
    let Some(api) = InterceptionApi::load() else {
        return false;
    };
    let ctx = unsafe { (api.create_context)() };
    if ctx.is_null() {
        warn!("interception.dll found, but kernel driver context failed (reboot required?)");
        return false;
    }
    let ctx_addr = ctx as usize;
    info!("Interception kernel filter active — mapped game keys will block raw OS events");

    std::thread::Builder::new()
        .name("tether-interception".into())
        .spawn(move || {
            let ctx = ctx_addr as *mut c_void;
            unsafe {
                (api.set_filter)(ctx, api.is_keyboard, INTERCEPTION_FILTER_KEY_ALL);
            }
            let mut hwid_cache: HashMap<i32, String> = HashMap::new();
            let mut last_gen = HWID_CACHE_GEN.load(Ordering::Relaxed);
            let mut stroke = [0u8; STROKE_BYTES];

            while !stop.load(Ordering::Relaxed) {
                let device = unsafe { (api.wait_with_timeout)(ctx, 50) };
                if device <= 0 {
                    continue;
                }
                let received = unsafe { (api.receive)(ctx, device, stroke.as_mut_ptr(), 1) };
                if received <= 0 {
                    continue;
                }
                let is_kbd = unsafe { (api.is_keyboard)(device) != 0 };
                if !is_kbd {
                    unsafe { (api.send)(ctx, device, stroke.as_ptr(), 1) };
                    continue;
                }

                let cur_gen = HWID_CACHE_GEN.load(Ordering::Relaxed);
                if cur_gen != last_gen {
                    hwid_cache.clear();
                    last_gen = cur_gen;
                }

                let hwid = hwid_cache
                    .entry(device)
                    .or_insert_with(|| {
                        let id = read_hwid(&api, ctx, device);
                        info!("Interception device {device} hwid: {:?}", id);
                        id
                    })
                    .clone();
                let ks = unsafe { *(stroke.as_ptr() as *const InterceptionKeyStroke) };
                let down = (ks.state & INTERCEPTION_KEY_UP) == 0;
                let vk = scancode_to_vk(ks.code, ks.state);

                let swallowed = if vk != 0 && vk != 0xFF {
                    mgr.handle_interception_key(device, &hwid, vk, down)
                } else {
                    false
                };

                if !swallowed {
                    unsafe { (api.send)(ctx, device, stroke.as_ptr(), 1) };
                }
            }

            unsafe { (api.destroy_context)(ctx) };
            std::thread::sleep(Duration::from_millis(10));
        })
        .is_ok()
}

fn read_hwid(api: &InterceptionApi, ctx: *mut c_void, device: i32) -> String {
    let mut buf = [0u16; 512];
    let bytes = unsafe {
        (api.get_hardware_id)(
            ctx,
            device,
            buf.as_mut_ptr() as *mut c_void,
            (buf.len() * 2) as u32,
        )
    };
    let units = (bytes as usize / 2).min(buf.len());
    // Keep embedded NUL separators so multi-string hardware ID entries can all be checked.
    String::from_utf16_lossy(&buf[..units])
        .trim_end_matches('\0')
        .to_string()
}
