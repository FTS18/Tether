pub mod auto_controls;
pub mod config;
pub mod discovery;
pub mod domain;
pub mod drivers;
pub mod input_bridge;
pub mod remote;
pub mod remote_admin;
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
}
