pub mod auto_controls;
pub mod config;
pub mod discovery;
pub mod domain;
pub mod drivers;
pub mod input_bridge;
pub mod kbd_splitter;
pub mod resolver;
pub mod server;
pub mod setup_checks;
pub mod slots;
pub mod store;
pub mod streaming;
pub mod tls;
pub mod tray;
pub mod window_watch;

use std::sync::Arc;

use tauri::{Manager, WindowEvent};
use tracing::{error, info};

use crate::config::Settings;
use crate::server::state::AppState;
use crate::server::{index_html_bytes, start_servers};

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    let settings = Settings::from_env();
    let ui_url = format!("http://127.0.0.1:{}/host", settings.local_ui_port);
    let state = AppState::new(settings, &index_html_bytes());

    let state_setup = Arc::clone(&state);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .setup(move |app| {
            let st = Arc::clone(&state_setup);
            let handles = tauri::async_runtime::block_on(async move {
                let handles = start_servers(Arc::clone(&st)).await?;
                st.start_background_tasks();
                Ok::<_, String>(handles)
            })
            .map_err(|e| {
                error!("Tether server boot failed: {e}");
                setup_checks::show_error_dialog("Tether — Port Already In Use", &e);
                std::io::Error::other(e)
            })?;
            let handles_arc = Arc::new(handles);

            if let Some(win) = app.get_webview_window("main") {
                if let Ok(parsed) = ui_url.parse() {
                    let _ = win.navigate(parsed);
                }
            }

            tray::setup_tray(app.handle(), Arc::clone(&state_setup), handles_arc)?;
            let data_dir = state_setup.settings.data_dir.clone();
            let https_port = state_setup.settings.port;
            let http_port = state_setup.settings.http_port;
            let vigem_ok = state_setup.driver_factory.status().available;
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(1200));
                setup_checks::maybe_prompt_first_run_setup(
                    data_dir,
                    https_port,
                    http_port,
                    vigem_ok,
                );
            });
            info!(
                "Tether native host running (phone URL: {})",
                state_setup.pair_url()
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the dashboard hides it to tray so connected phones keep playing.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| error!("Tauri runtime error: {e}"));
}

#[cfg(test)]
mod tests {
    use super::auto_controls::genre::classify_genre;
    use super::auto_controls::parser::{extract_live_prompts, parse_controls_from_lines};
    use super::domain::{ButtonHints, ForegroundWindowInfo, HintSource};
    use super::resolver::ProfileResolver;
    use super::store::ProfileStore;
    use super::streaming::fmp4::Fmp4BoxFramer;
    use std::sync::Arc;

    #[test]
    fn parser_extracts_singles_combos_and_hud_prompts() {
        let lines = vec![
            "A: Heavy Strike".to_string(),
            "RT + A: Finisher".to_string(),
            "[RB] Climb / Getup".to_string(),
            "Left Stick: Move / Aim".to_string(),
        ];
        let parsed = parse_controls_from_lines(&lines);
        assert_eq!(parsed.hints.south, "Heavy Strike");
        assert_eq!(parsed.hints.rb, "Climb / Getup");
        assert_eq!(parsed.hints.left_stick, "Move / Aim");
        assert_eq!(parsed.pending_macros.len(), 1);
        assert_eq!(parsed.pending_macros[0].rt, 1.0);

        let hud = extract_live_prompts(&["[Y] Reverse!".to_string()]);
        assert_eq!(hud.len(), 1);
        assert_eq!(hud[0].key, "north");
        assert_eq!(hud[0].label, "Reverse");
    }

    #[test]
    fn genre_and_waterfall_resolver_work() {
        let dir = std::env::temp_dir().join(format!("tether_test_{}", uuid::Uuid::new_v4()));
        let store = Arc::new(ProfileStore::new(&dir));
        let cache = Arc::new(super::auto_controls::lookup::AutoLookupCache::new(&dir, 4));
        let resolver = ProfileResolver::new(Arc::clone(&store), Arc::clone(&cache));

        assert!(classify_genre("chrome.exe", "Tether", "", "").is_none());
        assert!(classify_genre(
            "Tether.exe",
            "Tether Host",
            r"C:\Users\dubey\Desktop\wwe-play\Tether.exe",
            "",
        )
        .is_none());
        let wwe = resolver.resolve(
            &ForegroundWindowInfo {
                process_name: "WWE2K25_x64.exe".into(),
                window_title: "WWE 2K25".into(),
                exe_path: String::new(),
            },
            None,
            None,
            super::domain::ControlContext::Gameplay,
        );
        assert_eq!(wwe.profile.id, "wrestling-brawler");
        assert_eq!(wwe.source, HintSource::Preset);

        let menu = resolver.resolve(
            &ForegroundWindowInfo {
                process_name: "WWE2K25_x64.exe".into(),
                window_title: "WWE 2K25".into(),
                exe_path: String::new(),
            },
            None,
            None,
            super::domain::ControlContext::Menu,
        );
        assert_eq!(menu.button_hints.south, "Select");

        let fps = resolver.resolve(
            &ForegroundWindowInfo {
                process_name: "UnknownTactical.exe".into(),
                window_title: "Tactical Shooter".into(),
                exe_path: String::new(),
            },
            None,
            None,
            super::domain::ControlContext::Gameplay,
        );
        assert_eq!(fps.profile.id, "shooter-fps");
        assert_eq!(fps.source, HintSource::GenreAuto);

        let mut h = ButtonHints::default();
        assert!(h.set_by_key("south", "Kick"));
        assert_eq!(h.south, "Kick");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn fmp4_framer_emits_init_segment() {
        let mut framer = Fmp4BoxFramer::new();
        let mut ftyp = (12u32).to_be_bytes().to_vec();
        ftyp.extend_from_slice(b"ftyp");
        ftyp.extend_from_slice(b"isom");
        let mut moov = (8u32).to_be_bytes().to_vec();
        moov.extend_from_slice(b"moov");
        let mut chunk = ftyp;
        chunk.extend_from_slice(&moov);
        let (init, frags) = framer.feed(&chunk);
        assert!(init.is_some());
        assert_eq!(init.unwrap().len(), 20);
        assert!(frags.is_empty());
    }

    #[test]
    fn ds4_ex_abi_and_live_vigem_submit() {
        use super::domain::InputSnapshot;
        use super::drivers::ds4_ex::{Ds4ReportEx, Ds4SubmitReportEx, Ds4Touch, VigemDs4ExPad};
        use super::drivers::VirtualGamepad;
        use std::mem::size_of;

        assert_eq!(size_of::<Ds4Touch>(), 9);
        assert_eq!(size_of::<Ds4ReportEx>(), 63);
        assert_eq!(size_of::<Ds4SubmitReportEx>(), 71);

        if let Ok(client) = vigem_client::Client::connect() {
            let client = Arc::new(client);
            let mut pad = VigemDs4ExPad::connect(Arc::clone(&client)).expect("DS4Ex connect failed");
            let mut snap = InputSnapshot::default();
            snap.gyro = Some([10.0, -5.0, 2.5]);
            snap.accel = Some([0.0, 0.0, 1.0]);
            snap.touch = Some(super::domain::TouchPointInput {
                active: true,
                x: 0.5,
                y: 0.5,
                click: true,
            });
            pad.apply_state(&snap);
            // Windows takes ~100-500ms after wait_ready to queue the first DS4 HID read IRP.
            let mut last_res = Err(0);
            for _ in 0..10 {
                last_res = pad.submit_report(Ds4ReportEx::default());
                if last_res.is_ok() || last_res != Err(259) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            assert!(last_res.is_ok(), "submit_report failed with winerr: {:?}", last_res);
            pad.set_rumble_listener(Some(Arc::new(|_, _| {})));
            pad.reset();
        }
    }

    #[test]
    fn keyboard_splitter_maps_wasd_diagonals_and_panic_combo() {
        use super::domain::ButtonName;
        use super::kbd_splitter::keymap::*;

        let mut ks = KeyboardState::default();
        ks.set_key(VK_W, true);
        ks.set_key(VK_D, true);
        ks.set_key(VK_SPACE, true);
        ks.set_key(VK_K, true);
        let snap = ks.to_snapshot();
        assert!((snap.left_stick.x - std::f32::consts::FRAC_1_SQRT_2).abs() < 0.01);
        assert!((snap.left_stick.y - std::f32::consts::FRAC_1_SQRT_2).abs() < 0.01);
        assert_eq!(snap.rt, 1.0);
        assert!(snap.buttons.contains(&ButtonName::South));
        assert!(!ks.is_panic_combo());

        ks.set_key(VK_LCONTROL, true);
        ks.set_key(VK_LMENU, true);
        ks.set_key(VK_LSHIFT, true);
        assert!(ks.is_panic_combo());
        ks.clear();
        assert!(!ks.is_panic_combo());
    }

    #[test]
    fn keyboard_friendly_name_classifies_bus() {
        use super::kbd_splitter::devices::friendly_keyboard_name;
        assert!(friendly_keyboard_name(r"\\?\HID#VID_046D&PID_C31C#6&abc", 2).starts_with("HID Keyboard 2"));
        assert!(friendly_keyboard_name(r"\\?\USB#VID_1532&PID_0221#5&xyz", 1).starts_with("USB Keyboard 1"));
        assert_eq!(friendly_keyboard_name(r"\\?\ACPI#PNP0303#0", 1), "Built-in Keyboard 1");
    }

    #[test]
    fn slot_reaper_keeps_local_keyboard_seats_alive() {
        use super::config::DriverMode;
        use super::domain::ControllerType;
        use super::drivers::GamepadDriverFactory;
        use super::slots::SlotManager;

        let factory = Arc::new(GamepadDriverFactory::new(DriverMode::Noop));
        let mgr = SlotManager::new(factory, 4, 0.01);
        mgr.claim_slot("kbd-123", "USB Keyboard 1", "xbox_standard", ControllerType::Xbox360, Some(2), false)
            .expect("claim kbd slot");
        mgr.claim_slot("phone-456", "Phone", "xbox_standard", ControllerType::Xbox360, Some(3), false)
            .expect("claim phone slot");
        std::thread::sleep(std::time::Duration::from_millis(30));
        let expired = mgr.sweep_expired();
        assert_eq!(expired, vec![3]);
        assert_eq!(mgr.get_slot_for_client("kbd-123"), Some(2));
        assert_eq!(mgr.get_slot_for_client("phone-456"), None);
    }

    #[test]
    fn interception_hwid_matches_raw_input_path() {
        use super::kbd_splitter::interception::hwid_matches_device;
        let raw = r"\\?\HID#VID_1A2C&PID_6004&MI_00#8&43596ab&0&0000#{884b96c3-56ef-11d1-bc8c-00a0c91405dd}";
        assert!(hwid_matches_device(raw, r"HID\VID_1A2C&PID_6004&MI_00"));
        assert!(hwid_matches_device(raw, r"HID\VID_1A2C&PID_6004&MI_00\other"));
        assert!(hwid_matches_device(raw, "HID\\VID_1A2C&PID_6004&REV_0110&MI_00\0HID\\VID_1A2C&PID_6004&MI_00\0"));
        assert!(hwid_matches_device(raw, r"HID\VID_1A2C&PID_6004&REV_0110&MI_00"));
        assert!(hwid_matches_device(r"\\?\ACPI#FUJ7401#4&20cc726&0#{884b96c3-56ef-11d1-bc8c-00a0c91405dd}", "ACPI\\VEN_FUJ&DEV_7401\0ACPI\\FUJ7401\0"));
        assert!(!hwid_matches_device(raw, r"HID\VID_046D&PID_C31C"));
        assert_eq!(super::kbd_splitter::interception::scancode_to_vk(0x11, 0), 0x57); // W
        assert_eq!(super::kbd_splitter::interception::scancode_to_vk(0x48, 0x02), 0x26); // E0 + Up Arrow
    }

    #[test]
    fn kbm_driver_and_anticheat_guard_work() {
        use super::domain::{ButtonName, InputSnapshot, StickState};
        use super::drivers::kbm::snapshot_to_kbm;
        use super::kbd_splitter::anticheat::detect_anticheat_warning;

        let snap = InputSnapshot {
            buttons: vec![ButtonName::South, ButtonName::West, ButtonName::Lb],
            left_stick: StickState { x: 0.8, y: 0.9 },
            right_stick: StickState { x: 0.0, y: 0.0 },
            lt: 0.0,
            rt: 1.0,
            gyro: None,
            accel: None,
            touch: None,
        };
        let (desired, lb, rb) = snapshot_to_kbm(&snap, false, false);
        assert!(desired.keys.contains(&0x57)); // W
        assert!(desired.keys.contains(&0x44)); // D
        assert!(desired.keys.contains(&0x20)); // Space
        assert!(desired.keys.contains(&0x45)); // E
        assert!(desired.lmb);
        assert!(!desired.rmb);
        assert_eq!(desired.wheel_step, 120);
        assert!(lb && !rb);

        let (repeat, _, _) = snapshot_to_kbm(&snap, true, false);
        assert_eq!(repeat.wheel_step, 0);

        assert!(detect_anticheat_warning("VALORANT-Win64-Shipping.exe", "VALORANT", false).is_none());
        assert!(detect_anticheat_warning("FortniteClient-Win64-Shipping.exe", "Fortnite", true).is_some());
        assert!(detect_anticheat_warning("javaw.exe", "Minecraft 1.21", true).is_none());
    }
}
