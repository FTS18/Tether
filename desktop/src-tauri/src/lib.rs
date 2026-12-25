pub mod auto_controls;
pub mod config;
pub mod discovery;
pub mod domain;
pub mod drivers;
pub mod input_bridge;
pub mod kbd_splitter;
pub mod remote;
pub mod remote_admin;
pub mod resolver;
pub mod server;
pub mod setup_checks;
pub mod slots;
pub mod store;
pub mod streaming;
pub mod stun;
pub mod tls;
pub mod tray;
pub mod webrtc_peer;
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
                std::io::Error::other(e)
            })?;
            let handles_arc = Arc::new(handles);

            if let Some(win) = app.get_webview_window("main") {
                if let Ok(parsed) = ui_url.parse() {
                    let _ = win.navigate(parsed);
                }
            }

            tray::setup_tray(app.handle(), Arc::clone(&state_setup), handles_arc)?;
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
    fn str0m_webrtc_negotiates_datachannel_offer() {
        use std::time::Instant;
        use str0m::net::Protocol;
        use str0m::{Candidate, Rtc};

        let mut client_rtc = Rtc::new(Instant::now());
        let mut host_rtc = Rtc::new(Instant::now());
        if let Ok(c) = Candidate::host("127.0.0.1:50000".parse().unwrap(), Protocol::Udp) {
            client_rtc.add_local_candidate(c);
        }
        if let Ok(c) = Candidate::host("127.0.0.1:50001".parse().unwrap(), Protocol::Udp) {
            host_rtc.add_local_candidate(c);
        }
        let mut change = client_rtc.sdp_api();
        let _cid = change.add_channel("gamepad".into());
        let (offer, _pending) = change.apply().expect("offer generation failed");
        let parsed = str0m::change::SdpOffer::from_sdp_string(&offer.to_sdp_string())
            .expect("offer parse failed");
        let answer = host_rtc
            .sdp_api()
            .accept_offer(parsed)
            .expect("accept_offer failed");
        assert!(answer.to_sdp_string().contains("webrtc-datachannel"));
    }

    #[test]
    fn webrtc_select_local_dest_prefers_matching_subnet() {
        use std::net::SocketAddr;
        let locals: Vec<SocketAddr> = vec![
            "192.168.1.10:50000".parse().unwrap(),
            "10.253.237.37:50000".parse().unwrap(),
        ];
        let fallback: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let peer_lan: SocketAddr = "192.168.1.44:61234".parse().unwrap();
        let peer_hotspot: SocketAddr = "10.253.237.99:55112".parse().unwrap();
        assert_eq!(
            super::webrtc_peer::select_local_dest(peer_lan, &locals, fallback),
            "192.168.1.10:50000".parse::<SocketAddr>().unwrap()
        );
        assert_eq!(
            super::webrtc_peer::select_local_dest(peer_hotspot, &locals, fallback),
            "10.253.237.37:50000".parse::<SocketAddr>().unwrap()
        );
    }

    #[test]
    fn stun_roundtrips_xor_mapped_ipv4() {
        let tx = [1u8, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        let req = super::stun::build_binding_request(tx);
        assert_eq!(req.len(), 20);
        assert_eq!(&req[8..20], &tx);

        // Synthetic STUN Binding Response carrying XOR-MAPPED-ADDRESS 203.0.113.5:41234.
        let mut resp = vec![0u8; 32];
        resp[0..2].copy_from_slice(&0x0101u16.to_be_bytes());
        resp[2..4].copy_from_slice(&12u16.to_be_bytes());
        resp[4..8].copy_from_slice(&0x2112_A442u32.to_be_bytes());
        resp[8..20].copy_from_slice(&tx);
        resp[20..22].copy_from_slice(&0x0020u16.to_be_bytes());
        resp[22..24].copy_from_slice(&8u16.to_be_bytes());
        resp[25] = 0x01;
        let xport = 41234u16 ^ 0x2112u16;
        resp[26..28].copy_from_slice(&xport.to_be_bytes());
        let cookie = 0x2112_A442u32.to_be_bytes();
        resp[28] = 203 ^ cookie[0];
        resp[29] = 0 ^ cookie[1];
        resp[30] = 113 ^ cookie[2];
        resp[31] = 5 ^ cookie[3];

        let parsed = super::stun::parse_binding_response(&resp, tx).expect("valid STUN addr");
        assert_eq!(parsed.to_string(), "203.0.113.5:41234");
    }

    #[test]
    fn annexb_chunker_groups_sps_pps_idr() {
        let mut chunker = super::streaming::h264::AnnexBChunker::new();
        let stream: Vec<u8> = [
            &[0, 0, 0, 1, 0x67, 0x42][..], // SPS (type 7)
            &[0, 0, 0, 1, 0x68, 0xCE][..], // PPS (type 8)
            &[0, 0, 0, 1, 0x65, 0x88][..], // IDR (type 5)
            &[0, 0, 0, 1, 0x41, 0x9A][..], // P-slice (type 1)
            &[0, 0, 0, 1, 0x41, 0x9B][..], // trailing delimiter to flush previous AU
        ]
        .concat();
        let aus = chunker.feed(&stream);
        assert_eq!(aus.len(), 2);
        assert!(aus[0].starts_with(&[0, 0, 0, 1, 0x67]));
        assert!(aus[0].ends_with(&[0, 0, 0, 1, 0x65, 0x88]));
        assert_eq!(aus[1], vec![0, 0, 0, 1, 0x41, 0x9A]);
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
}
