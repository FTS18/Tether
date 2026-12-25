use std::net::{IpAddr, Ipv4Addr};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DriverMode {
    Auto,
    Vigem,
    Noop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VisionProviderMode {
    None,
    Gemini,
    OpenAi,
    Ollama,
}

#[derive(Debug, Clone)]
pub struct Settings {
    pub host: String,
    pub port: u16,
    pub local_ui_port: u16,
    pub max_players: usize,
    pub heartbeat_timeout_secs: f64,
    pub window_poll_interval_ms: u64,
    pub driver_mode: DriverMode,
    pub data_dir: PathBuf,
    pub certs_dir: PathBuf,
    pub stream_enabled: bool,
    pub stream_width: u32,
    pub stream_fps: u32,
    pub stream_bitrate_kbps: u32,
    pub stream_encoder: String,
    pub stream_output_index: u32,
    pub stream_max_viewers: usize,
    pub audio_enabled: bool,
    pub join_pin: String,
    pub auto_lookup_enabled: bool,
    pub auto_lookup_timeout_secs: u64,
    pub ocr_enabled: bool,
    pub prompt_watcher_enabled: bool,
    pub prompt_watcher_interval_ms: u64,
    pub vision_provider: VisionProviderMode,
    pub gemini_api_key: String,
    pub openai_api_key: String,
    pub ollama_url: String,
    pub ollama_model: String,
    pub remote_enabled: bool,
    pub signaling_url: String,
    pub public_site_url: String,
    pub vite_dev_url: Option<String>,
}

impl Settings {
    pub fn from_env() -> Self {
        let base_dir = resolve_app_data_dir();
        let workspace_certs = resolve_workspace_certs_dir();
        let certs_dir = workspace_certs.unwrap_or_else(|| base_dir.join("certs"));

        let port = env_u16("PORT", 8765);
        let local_ui_port = env_u16("TETHER_UI_PORT", port.saturating_add(1));

        let driver_mode = match env_str("DRIVER_MODE", "auto").to_lowercase().as_str() {
            "vigem" => DriverMode::Vigem,
            "noop" => DriverMode::Noop,
            _ => DriverMode::Auto,
        };

        let vision_provider = match env_str("VISION_API_PROVIDER", "none").to_lowercase().as_str() {
            "gemini" => VisionProviderMode::Gemini,
            "openai" => VisionProviderMode::OpenAi,
            "ollama" => VisionProviderMode::Ollama,
            _ => VisionProviderMode::None,
        };

        Self {
            host: env_str("HOST", "0.0.0.0"),
            port,
            local_ui_port,
            max_players: env_u16("MAX_PLAYERS", 4).clamp(1, 4) as usize,
            heartbeat_timeout_secs: env_str("HEARTBEAT_TIMEOUT_SECONDS", "12")
                .parse::<f64>()
                .unwrap_or(12.0)
                .clamp(3.0, 120.0),
            window_poll_interval_ms: (env_str("WINDOW_POLL_INTERVAL_SECONDS", "1.0")
                .parse::<f64>()
                .unwrap_or(1.0)
                .clamp(0.25, 10.0)
                * 1000.0) as u64,
            driver_mode,
            data_dir: base_dir.join("data"),
            certs_dir,
            stream_enabled: env_bool("STREAM_ENABLED", true),
            stream_width: env_u32("STREAM_WIDTH", 1280).clamp(640, 1920),
            stream_fps: env_u32("STREAM_FPS", 30).clamp(15, 60),
            stream_bitrate_kbps: env_u32("STREAM_BITRATE_KBPS", 3500).clamp(800, 16000),
            stream_encoder: env_str("STREAM_ENCODER", "auto").to_lowercase(),
            stream_output_index: env_u32("STREAM_OUTPUT_INDEX", 0).min(8),
            stream_max_viewers: env_u32("STREAM_MAX_VIEWERS", 4).clamp(1, 8) as usize,
            audio_enabled: env_bool("AUDIO_ENABLED", true),
            join_pin: env_str("JOIN_PIN", "").chars().take(12).collect(),
            auto_lookup_enabled: env_bool("AUTO_LOOKUP_ENABLED", true),
            auto_lookup_timeout_secs: env_u32("AUTO_LOOKUP_TIMEOUT_SECONDS", 6).clamp(2, 20) as u64,
            ocr_enabled: env_bool("OCR_ENABLED", true),
            prompt_watcher_enabled: env_bool("PROMPT_WATCHER_ENABLED", false),
            prompt_watcher_interval_ms: (env_str("PROMPT_WATCHER_INTERVAL_SECONDS", "1.4")
                .parse::<f64>()
                .unwrap_or(1.4)
                .clamp(0.8, 5.0)
                * 1000.0) as u64,
            vision_provider,
            gemini_api_key: env_str("TETHER_GEMINI_API_KEY", ""),
            openai_api_key: env_str("TETHER_OPENAI_API_KEY", ""),
            ollama_url: env_str("TETHER_OLLAMA_URL", "http://127.0.0.1:11434"),
            ollama_model: env_str("TETHER_OLLAMA_MODEL", "llava"),
            remote_enabled: env_bool("TETHER_REMOTE_ENABLED", false),
            signaling_url: env_str(
                "TETHER_SIGNALING_URL",
                "https://tether-signaling.dubeyananay.workers.dev",
            )
            .trim_end_matches('/')
            .to_string(),
            public_site_url: env_str("TETHER_PUBLIC_SITE_URL", "https://tetherio.pages.dev")
                .trim_end_matches('/')
                .to_string(),
            vite_dev_url: resolve_vite_dev_url(),
        }
    }
}

fn resolve_vite_dev_url() -> Option<String> {
    if !env_bool("TETHER_DEV_HMR", true) {
        return None;
    }
    if let Ok(explicit) = std::env::var("TETHER_VITE_DEV_URL") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.trim_end_matches('/').to_string());
        }
    }
    if has_neighbor_client_workspace() {
        return Some("http://127.0.0.1:5173".to_string());
    }
    None
}

fn has_neighbor_client_workspace() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(5) {
            if anc.join("client").join("vite.config.ts").is_file() {
                return true;
            }
        }
    }
    PathBuf::from("client").join("vite.config.ts").is_file()
}

fn resolve_app_data_dir() -> PathBuf {
    if let Ok(explicit) = std::env::var("TETHER_DATA_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("Tether");
    }
    PathBuf::from(".")
}

fn resolve_workspace_certs_dir() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(6) {
            let candidate = ancestor.join("certs");
            if candidate.join("tether-rootCA.pem").is_file() {
                return Some(candidate);
            }
        }
    }
    let cwd_certs = PathBuf::from("certs");
    if cwd_certs.join("tether-rootCA.pem").is_file() {
        return Some(cwd_certs);
    }
    None
}

pub fn discover_lan_ipv4() -> Vec<String> {
    let mut ips: Vec<String> = Vec::new();
    if let Ok(primary) = local_ip_address::local_ip() {
        if let IpAddr::V4(v4) = primary {
            if is_usable_lan_v4(v4) {
                ips.push(v4.to_string());
            }
        }
    }
    if let Ok(list) = local_ip_address::list_afinet_netifas() {
        for (iface, ip) in list {
            let name_lower = iface.to_lowercase();
            if name_lower.contains("wsl")
                || name_lower.contains("hyper-v")
                || name_lower.contains("vethernet")
                || name_lower.contains("docker")
            {
                continue;
            }
            if let IpAddr::V4(v4) = ip {
                if is_usable_lan_v4(v4) {
                    let s = v4.to_string();
                    if !ips.contains(&s) {
                        ips.push(s);
                    }
                }
            }
        }
    }
    if ips.is_empty() {
        ips.push("127.0.0.1".to_string());
    }
    ips
}

fn is_usable_lan_v4(ip: Ipv4Addr) -> bool {
    if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() {
        return false;
    }
    // Filter common WSL / Hyper-V default NAT ranges (172.16-31.x.x only if not primary).
    true
}

fn env_str(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

fn env_u16(key: &str, default: u16) -> u16 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(default)
}

fn env_u32(key: &str, default: u32) -> u32 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(default)
}

fn env_bool(key: &str, default: bool) -> bool {
    match std::env::var(key)
        .ok()
        .map(|v| v.trim().to_lowercase())
        .as_deref()
    {
        Some("1" | "true" | "yes" | "on") => true,
        Some("0" | "false" | "no" | "off") => false,
        _ => default,
    }
}
