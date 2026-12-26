use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::process::Command;

use serde::Serialize;
use windows::core::PCWSTR;
use windows::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, IDYES, MB_ICONERROR, MB_ICONQUESTION, MB_OK, MB_YESNO,
};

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
    let (fw_ok, net_profile) = check_firewall_and_profile(state.settings.port, state.settings.http_port);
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
            label: format!("Local Wi-Fi Firewall (TCP {}, {})", state.settings.port, state.settings.http_port),
            status: if fw_ok { "ok" } else { "warn" }.into(),
            detail: if fw_ok {
                format!("Allowed on local subnet ({net_profile} Wi-Fi works).")
            } else {
                format!("One-click allow needed ({net_profile} Wi-Fi — no Settings trip).")
            },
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

pub fn check_firewall_and_profile(https_port: u16, http_port: u16) -> (bool, String) {
    let cmd = format!(
        "$r1 = Get-NetFirewallRule -DisplayName 'Tether LAN HTTPS {https_port}' -ErrorAction SilentlyContinue; \
         $r2 = Get-NetFirewallRule -DisplayName 'Tether LAN HTTP {http_port}' -ErrorAction SilentlyContinue; \
         $r3 = Get-NetFirewallRule -DisplayName 'Tether LAN Discovery 45876' -ErrorAction SilentlyContinue; \
         $p = (Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object {{ $_.IPv4Connectivity -ne 'Disconnected' }} | Select-Object -First 1 -ExpandProperty NetworkCategory); \
         if (-not $p) {{ $p = (Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty NetworkCategory) }}; \
         if (-not $p) {{ $p = 'Not detected' }}; \
         Write-Output (\"$([bool]($r1 -and $r2 -and $r3))|$p\")"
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

/// Scopes inbound rules strictly to LocalSubnet on Private and Public profiles so home
/// Wi-Fi and mobile hotspots work immediately without manually changing Windows settings.
pub fn trigger_firewall_prompt(https_port: u16, http_port: u16) {
    let ps = format!(
        "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command \"\
         if (-not (Get-NetFirewallRule -DisplayName ''Tether LAN HTTPS {https_port}'' -ErrorAction SilentlyContinue)) {{ \
           New-NetFirewallRule -DisplayName ''Tether LAN HTTPS {https_port}'' -Direction Inbound -Protocol TCP -LocalPort {https_port} -RemoteAddress LocalSubnet -Profile Any -Action Allow \
         }}; \
         if (-not (Get-NetFirewallRule -DisplayName ''Tether LAN HTTP {http_port}'' -ErrorAction SilentlyContinue)) {{ \
           New-NetFirewallRule -DisplayName ''Tether LAN HTTP {http_port}'' -Direction Inbound -Protocol TCP -LocalPort {http_port} -RemoteAddress LocalSubnet -Profile Any -Action Allow \
         }}; \
         if (-not (Get-NetFirewallRule -DisplayName ''Tether LAN Discovery 45876'' -ErrorAction SilentlyContinue)) {{ \
           New-NetFirewallRule -DisplayName ''Tether LAN Discovery 45876'' -Direction Inbound -Protocol UDP -LocalPort 45876 -RemoteAddress LocalSubnet -Profile Any -Action Allow \
         }}\"'"
    );
    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

pub fn show_error_dialog(title: &str, message: &str) {
    let t = to_wide_null(title);
    let m = to_wide_null(message);
    unsafe {
        MessageBoxW(None, PCWSTR(m.as_ptr()), PCWSTR(t.as_ptr()), MB_OK | MB_ICONERROR);
    }
}

/// Runs once per install (marker file in data_dir) to offer a single consolidated setup
/// prompt so users do not need to visit Windows Settings or click multiple setup buttons.
pub fn maybe_prompt_first_run_setup(
    data_dir: std::path::PathBuf,
    https_port: u16,
    http_port: u16,
    vigem_available: bool,
) {
    let marker = data_dir.join(".first_run_setup_v1");
    if marker.is_file() {
        return;
    }
    let (fw_ok, _) = check_firewall_and_profile(https_port, http_port);
    let _ = std::fs::create_dir_all(&data_dir);
    let _ = std::fs::write(&marker, b"1");
    if fw_ok && vigem_available {
        return;
    }

    let mut lines: Vec<&str> = Vec::new();
    if !fw_ok {
        lines.push("• Allow local Wi-Fi access (TCP 8765/8767, UDP 45876 — LocalSubnet only, works on Private & Public Wi-Fi/hotspots)");
    }
    if !vigem_available {
        lines.push("• Open ViGEmBus driver setup (needed for virtual Xbox 360 / DS4 pads)");
    }
    let body = format!(
        "Tether needs quick one-time setup so phones can connect with zero extra steps:\n\n{}\n\nRun setup now?",
        lines.join("\n")
    );
    let title = to_wide_null("Tether — First-Time Setup");
    let text = to_wide_null(&body);
    let choice = unsafe {
        MessageBoxW(
            None,
            PCWSTR(text.as_ptr()),
            PCWSTR(title.as_ptr()),
            MB_YESNO | MB_ICONQUESTION,
        )
    };
    if choice == IDYES {
        if !fw_ok {
            trigger_firewall_prompt(https_port, http_port);
        }
        if !vigem_available {
            let _ = launch_vigembus_installer();
        }
    }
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

const INTERCEPTION_ZIP_URL: &str =
    "https://github.com/oblitum/Interception/releases/download/v1.0.1/Interception.zip";
const INTERCEPTION_ZIP_SHA256: &str =
    "AD038963D6413055765128B0B931F6E765147C9916DBA79E65D872B261F9AF10";

fn spawn_elevated_ps(script_body: &str) -> Result<(), String> {
    let tmp_script = std::env::temp_dir().join("tether-interception-action.ps1");
    std::fs::write(&tmp_script, script_body)
        .map_err(|e| format!("Failed writing helper script: {e}"))?;
    let script_path = tmp_script.to_string_lossy().replace('\'', "''");
    let launcher = format!(
        "Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"{script_path}\"'"
    );
    Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &launcher])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed requesting Administrator prompt: {e}"))?;
    Ok(())
}

/// 1-click opt-in installer: downloads official Interception v1.0.1, verifies SHA-256,
/// places `interception.dll` next to Tether.exe and `%APPDATA%\Tether`, and runs `/install`.
pub fn launch_interception_installer() -> Result<String, String> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().into_owned()))
        .unwrap_or_default()
        .replace('\'', "''");
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$url = '{INTERCEPTION_ZIP_URL}'
$expectedHash = '{INTERCEPTION_ZIP_SHA256}'
$exeDir = '{exe_dir}'
$appDir = Join-Path $env:APPDATA 'Tether'
$tmp = Join-Path $env:TEMP 'tether-interception-install'
$zip = Join-Path $tmp 'Interception.zip'
Write-Host '=== Tether: Interception Keyboard Blocker Setup ===' -ForegroundColor White
Write-Host 'NOTE: Kernel driver used for 2-keyboard blocking (same keys).' -ForegroundColor Gray
Write-Host '      Some anti-cheat games (EAC/Vanguard/BattlEye) may reject it.' -ForegroundColor Gray
Write-Host ''
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $tmp, $appDir | Out-Null
Write-Host '1/4 Downloading official Interception v1.0.1...'
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
Write-Host '2/4 Verifying SHA-256 checksum...'
$actual = (Get-FileHash -Path $zip -Algorithm SHA256).Hash
if ($actual -ne $expectedHash) {{
    throw "SHA-256 mismatch! Expected $expectedHash, got $actual"
}}
Write-Host '3/4 Extracting and installing interception.dll...'
Expand-Archive -Path $zip -DestinationPath $tmp -Force
$dll = Join-Path $tmp 'Interception\library\x64\interception.dll'
$inst = Join-Path $tmp 'Interception\command line installer\install-interception.exe'
Copy-Item -Path $dll -Destination (Join-Path $appDir 'interception.dll') -Force
Copy-Item -Path $inst -Destination (Join-Path $appDir 'install-interception.exe') -Force
if ($exeDir -and (Test-Path $exeDir)) {{
    Copy-Item -Path $dll -Destination (Join-Path $exeDir 'interception.dll') -Force -ErrorAction SilentlyContinue
}}
Write-Host '4/4 Registering Interception kernel driver...'
& (Join-Path $appDir 'install-interception.exe') /install
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
Write-Host ''
Write-Host 'Done! Restart Windows once so the driver loads, then open Tether.exe.' -ForegroundColor Green
$ans = Read-Host 'Restart Windows now? (y/N)'
if ($ans -match '^[Yy]') {{ Restart-Computer -Force }}
"#
    );
    spawn_elevated_ps(&script)?;
    Ok("Approve the Admin prompt to install Interception (SHA-256 verified), then reboot once.".into())
}

pub fn launch_interception_uninstaller() -> Result<String, String> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().into_owned()))
        .unwrap_or_default()
        .replace('\'', "''");
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$url = '{INTERCEPTION_ZIP_URL}'
$expectedHash = '{INTERCEPTION_ZIP_SHA256}'
$exeDir = '{exe_dir}'
$appDir = Join-Path $env:APPDATA 'Tether'
$inst = Join-Path $appDir 'install-interception.exe'
Write-Host '=== Tether: Remove Interception Driver ===' -ForegroundColor White
if (-not (Test-Path $inst)) {{
    $tmp = Join-Path $env:TEMP 'tether-interception-uninstall'
    $zip = Join-Path $tmp 'Interception.zip'
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $tmp, $appDir | Out-Null
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    $actual = (Get-FileHash -Path $zip -Algorithm SHA256).Hash
    if ($actual -ne $expectedHash) {{ throw 'SHA-256 mismatch on Interception.zip' }}
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    Copy-Item (Join-Path $tmp 'Interception\command line installer\install-interception.exe') -Destination $inst -Force
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}}
& $inst /uninstall
Remove-Item (Join-Path $appDir 'interception.dll') -Force -ErrorAction SilentlyContinue
if ($exeDir) {{
    Remove-Item (Join-Path $exeDir 'interception.dll') -Force -ErrorAction SilentlyContinue
}}
Write-Host ''
Write-Host 'Removed! Restart Windows to unload the driver.' -ForegroundColor Green
$ans = Read-Host 'Restart Windows now? (y/N)'
if ($ans -match '^[Yy]') {{ Restart-Computer -Force }}
"#
    );
    spawn_elevated_ps(&script)?;
    Ok("Approve the Admin prompt to uninstall Interception, then reboot once.".into())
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
