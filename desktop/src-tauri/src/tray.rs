use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::Arc;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::server::state::AppState;
use crate::server::ServerHandles;
use crate::setup_checks::trigger_firewall_prompt;
use crate::streaming::pipelines::CREATE_NO_WINDOW;

pub fn setup_tray(
    app: &AppHandle,
    state: Arc<AppState>,
    handles: Arc<ServerHandles>,
) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open Dashboard", true, None::<&str>)?;
    let copy_item = MenuItem::with_id(app, "copy", "Copy Phone URL", true, None::<&str>)?;
    let fw_item = MenuItem::with_id(app, "firewall", "Allow LAN Port (Admin)", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Tether", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &copy_item, &fw_item, &sep, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("tether-tray")
        .menu(&menu)
        .tooltip(format!("Tether Host — {}", state.pair_url()));

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let state_menu = Arc::clone(&state);
    let handles_menu = Arc::clone(&handles);
    builder
        .on_menu_event(move |app_handle, event| match event.id().as_ref() {
            "open" => show_main_window(app_handle),
            "copy" => copy_to_clipboard(&state_menu.pair_url()),
            "firewall" => {
                trigger_firewall_prompt(state_menu.settings.port, state_menu.settings.http_port);
            }
            "quit" => {
                let st = Arc::clone(&state_menu);
                let hd = Arc::clone(&handles_menu);
                let handle_clone = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    hd.graceful_shutdown();
                    st.shutdown().await;
                    handle_clone.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn copy_to_clipboard(text: &str) {
    use std::io::Write;
    use std::process::Stdio;
    if let Ok(mut child) = Command::new("clip.exe")
        .stdin(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes());
        }
        let _ = child.wait();
    }
}
