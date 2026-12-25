use std::os::windows::process::CommandExt;
use std::process::Command;

use serde::Serialize;

use crate::config::Settings;
use crate::server::state::AppState;
use crate::streaming::pipelines::{detect_available_encoders, has_ffmpeg, CREATE_NO_WINDOW};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCheckItem {
    pub id: String,
    pub label: String,
    pub status: String,
    pub detail: String,
    pub action: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemChecksReport {
    pub version: String,
    pub privacy_mode: bool,
    pub updater_configured: bool,
    pub update_feed_url: String,
    pub items: Vec<SystemCheckItem>,
}

pub fn run_system_checks(state: &AppState) -> SystemChecksReport {
    let driver = state.driver_factory.status();
    let ffmpeg_ok = has_ffmpeg();
    let encoders: Vec<String> = {
        let mut list: Vec<String> = detect_available_encoders().into_iter().collect();
        list.sort();
        list
    };
    let (fw_ok, net_profile) = check_firewall_and_profile(state.settings.port);
    let tls_mode = if state.settings.certs_dir.join("tether-rootCA-key.pem").is_file() {
        "rcgen"
    } else {
        "mkcert"
    };
    let feed_url = std::env::var("TETHER_UPDATE_FEED_URL").unwrap_or_default();

    let items = vec![
        SystemCheckItem {
            id: "vigem".into(),
            label: "ViGEmBus Driver".into(),
            status: if driver.available { "ok" } else { "missing" }.into(),
            detail: if driver.available {
                "Virtual Xbox 360 & DS4 controllers active.".into()
            } else {
                driver.reason
            },
            action: if driver.available { None } else { Some("install_vigem".into()) },
        },
        SystemCheckItem {
            id: "ffmpeg".into(),
            label: "FFmpeg Streaming".into(),
            status: if ffmpeg_ok { "ok" } else { "warn" }.into(),
            detail: if ffmpeg_ok {
                let enc_label = if encoders.is_empty() {
                    "default".to_string()
                } else {
                    encoders.join(", ")
                };
                format!("Ready ({enc_label})")
            } else {
                "Optional for screen streaming & OCR scan.".into()
            },
            action: if ffmpeg_ok { None } else { Some("install_ffmpeg".into()) },
        },
        SystemCheckItem {
            id: "firewall".into(),
            label: format!("Firewall (TCP {})", state.settings.port),
            status: if fw_ok { "ok" } else { "warn" }.into(),
            detail: format!("Network profile: {net_profile}"),
            action: if fw_ok { None } else { Some("allow_firewall".into()) },
        },
        SystemCheckItem {
            id: "tls".into(),
            label: "Local HTTPS CA".into(),
            status: "ok".into(),
            detail: format!("Active ({tls_mode}) — private key stays on this PC."),
            action: None,
        },
        SystemCheckItem {
            id: "privacy".into(),
            label: "Privacy Mode".into(),
            status: "ok".into(),
            detail: "Zero account · Zero telemetry · LAN-first.".into(),
            action: None,
        },
    ];

    SystemChecksReport {
        version: env!("CARGO_PKG_VERSION").into(),
        privacy_mode: true,
        updater_configured: !feed_url.trim().is_empty(),
        update_feed_url: feed_url,
        items,
    }
}

fn check_firewall_and_profile(port: u16) -> (bool, String) {
    let cmd = format!(
        "$r = Get-NetFirewallRule -DisplayName 'Tether LAN Port {port}' -ErrorAction SilentlyContinue; \
         $p = (Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty NetworkCategory); \
         if (-not $p) {{ $p = 'Unknown' }}; \
         Write-Output (\"$([bool]$r)|$p\")"
    );
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &cmd])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Ok(output) = out {
        let line = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if let Some((rule_str, prof)) = line.split_once('|') {
            return (rule_str.eq_ignore_ascii_case("true"), prof.trim().to_string());
        }
    }
    (false, "Unknown".into())
}

pub fn trigger_firewall_prompt(port: u16) {
    let ps = format!(
        "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command \"if (-not (Get-NetFirewallRule -DisplayName ''Tether LAN Port {port}'' -ErrorAction SilentlyContinue)) {{ New-NetFirewallRule -DisplayName ''Tether LAN Port {port}'' -Direction Inbound -Protocol TCP -LocalPort {port} -Profile Private -Action Allow }}\"'"
    );
    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

pub fn launch_vigembus_installer() -> Result<String, String> {
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(4) {
            let script = anc.join("scripts").join("install-vigembus.ps1");
            if script.is_file() {
                Command::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                        &script.to_string_lossy(),
                    ])
                    .spawn()
                    .map_err(|e| format!("Failed launching installer: {e}"))?;
                return Ok("Launched ViGEmBus setup script.".into());
            }
        }
    }
    // Standalone PC without repo scripts: open official ViGEmBus release page in browser.
    Command::new("cmd.exe")
        .args([
            "/C",
            "start",
            "",
            "https://github.com/nefarius/ViGEmBus/releases/latest",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed opening browser: {e}"))?;
    Ok("Opened official ViGEmBus download page.".into())
}

pub fn launch_ffmpeg_installer() -> Result<String, String> {
    Command::new("cmd.exe")
        .args([
            "/C",
            "start",
            "Install FFmpeg",
            "winget",
            "install",
            "--id",
            "Gyan.FFmpeg",
            "--exact",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ])
        .spawn()
        .map_err(|e| format!("Failed launching winget: {e}"))?;
    Ok("Launched FFmpeg installer via winget.".into())
}

pub async fn check_for_updates(settings: &Settings) -> serde_json::Value {
    let feed = std::env::var("TETHER_UPDATE_FEED_URL")
        .unwrap_or_default()
        .trim()
        .to_string();
    let current = env!("CARGO_PKG_VERSION");
    if feed.is_empty() {
        return serde_json::json!({
            "configured": false,
            "currentVersion": current,
            "updateAvailable": false,
            "message": "Set TETHER_UPDATE_FEED_URL to your GitHub Releases latest.json feed.",
        });
    }
    let _ = settings;
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return serde_json::json!({
                "configured": true,
                "currentVersion": current,
                "updateAvailable": false,
                "error": e.to_string(),
            });
        }
    };
    match client.get(&feed).send().await {
        Ok(resp) => match resp.json::<serde_json::Value>().await {
            Ok(data) => {
                let latest = data
                    .get("version")
                    .and_then(|v| v.as_str())
                    .unwrap_or(current)
                    .trim_start_matches('v')
                    .to_string();
                let available = latest != current && compare_semver(&latest, current);
                serde_json::json!({
                    "configured": true,
                    "currentVersion": current,
                    "latestVersion": latest,
                    "updateAvailable": available,
                    "notes": data.get("notes").and_then(|v| v.as_str()).unwrap_or(""),
                    "url": data
                        .pointer("/platforms/windows-x86_64/url")
                        .and_then(|v| v.as_str())
                        .unwrap_or(""),
                })
            }
            Err(e) => serde_json::json!({
                "configured": true,
                "currentVersion": current,
                "updateAvailable": false,
                "error": format!("Invalid update manifest: {e}"),
            }),
        },
        Err(e) => serde_json::json!({
            "configured": true,
            "currentVersion": current,
            "updateAvailable": false,
            "error": format!("Update check failed: {e}"),
        }),
    }
}

fn compare_semver(candidate: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.split('.')
            .take(3)
            .map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().unwrap_or(0))
            .collect()
    };
    parse(candidate) > parse(current)
}
