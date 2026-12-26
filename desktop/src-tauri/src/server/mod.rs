pub mod routes_auto;
pub mod routes_core;
pub mod routes_kbd;
pub mod routes_stream;
pub mod routes_system;
pub mod state;
pub mod vite_proxy;
pub mod ws_ctrl;

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{FromRequestParts, State, WebSocketUpgrade};
use axum::http::{header, HeaderValue, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use axum_server::tls_rustls::RustlsConfig;
use axum_server::Handle;
use rust_embed::RustEmbed;
use tower_http::cors::CorsLayer;
use tracing::{error, info};

use crate::server::state::AppState;
use crate::tls::ensure_tls_certs;

#[derive(RustEmbed)]
#[folder = "../../client/dist"]
pub struct ClientAssets;

/// Prefers a neighboring client/dist folder for instant UI hot-reload without Rust rebuilds;
/// falls back to the embedded bundle when Tether.exe is run standalone.
pub fn resolve_disk_dist_dir() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("TETHER_STATIC_DIR") {
        let p = PathBuf::from(explicit.trim());
        if p.join("index.html").is_file() {
            return Some(p.canonicalize().unwrap_or(p));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(5) {
            let candidate = anc.join("client").join("dist");
            if candidate.join("index.html").is_file() {
                return Some(candidate.canonicalize().unwrap_or(candidate));
            }
        }
    }
    let cwd = PathBuf::from("client").join("dist");
    if cwd.join("index.html").is_file() {
        return Some(cwd.canonicalize().unwrap_or(cwd));
    }
    None
}

pub fn index_html_bytes() -> Vec<u8> {
    if let Some(dir) = resolve_disk_dist_dir() {
        if let Ok(bytes) = std::fs::read(dir.join("index.html")) {
            return bytes;
        }
    }
    ClientAssets::get("index.html")
        .map(|f| f.data.into_owned())
        .unwrap_or_default()
}

fn read_disk_asset(dist_dir: &Path, rel: &str) -> Option<(String, Vec<u8>)> {
    if !rel.is_empty() {
        let candidate = dist_dir.join(rel);
        if let Ok(canon) = candidate.canonicalize() {
            if canon.starts_with(dist_dir) && canon.is_file() {
                if let Ok(bytes) = std::fs::read(&canon) {
                    return Some((rel.to_string(), bytes));
                }
            }
        }
    }
    let index = dist_dir.join("index.html");
    std::fs::read(index)
        .ok()
        .map(|bytes| ("index.html".to_string(), bytes))
}

fn build_router(state: Arc<AppState>, include_admin: bool) -> Router {
    let base = Router::new()
        .merge(routes_core::router())
        .merge(routes_auto::router())
        .merge(routes_stream::router())
        .merge(if include_admin {
            routes_system::router()
        } else {
            routes_system::lan_router()
        })
        .merge(ws_ctrl::router());
    let router = if include_admin {
        base.merge(routes_kbd::router())
    } else {
        base
    };
    router
        .fallback(serve_spa)
        .layer(axum::middleware::map_response(add_pna_header))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn add_pna_header(mut resp: Response) -> Response {
    // Allow Chrome/Edge Private Network Access preflights when paired from a public origin.
    resp.headers_mut().insert(
        header::HeaderName::from_static("access-control-allow-private-network"),
        HeaderValue::from_static("true"),
    );
    resp
}

async fn serve_spa(
    State(state): State<Arc<AppState>>,
    req: Request<Body>,
) -> Response {
    if vite_proxy::is_websocket_upgrade(&req) {
        if let Some(base) = state.settings.vite_dev_url.clone() {
            let (mut parts, _) = req.into_parts();
            let pq = parts
                .uri
                .path_and_query()
                .map(|x| x.as_str().to_string())
                .unwrap_or_else(|| "/".to_string());
            let proto = parts
                .headers
                .get("sec-websocket-protocol")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.split(',').next().unwrap_or(s).trim().to_string());
            if let Ok(ws) = WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
                return vite_proxy::proxy_vite_ws(ws, base, pq, proto).await;
            }
        }
        return vite_proxy::dev_hmr_offline_response();
    }

    let raw = req.uri().path().trim_start_matches('/').to_string();
    let pq = req
        .uri()
        .path_and_query()
        .map(|x| x.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    let accept = req
        .headers()
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    if let Some(proxied) = vite_proxy::try_proxy_http(&state, &pq, accept).await {
        return proxied;
    }

    let resolved = if let Some(dir) = resolve_disk_dist_dir() {
        read_disk_asset(&dir, &raw)
    } else {
        None
    };

    let (chosen_path, data) = match resolved {
        Some(pair) => pair,
        None => match (!raw.is_empty()).then(|| ClientAssets::get(&raw)).flatten() {
            Some(file) => (raw.to_string(), file.data.into_owned()),
            None => match ClientAssets::get("index.html") {
                Some(file) => ("index.html".to_string(), file.data.into_owned()),
                None => return (StatusCode::NOT_FOUND, "Client bundle missing").into_response(),
            },
        },
    };

    let mime = mime_guess::from_path(&chosen_path).first_or_octet_stream();
    let mut resp = Response::new(Body::from(data));
    if let Ok(ct) = HeaderValue::from_str(mime.as_ref()) {
        resp.headers_mut().insert(header::CONTENT_TYPE, ct);
    }
    if matches!(
        chosen_path.as_str(),
        "index.html" | "sw.js" | "manifest.webmanifest"
    ) {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache, no-store, must-revalidate"),
        );
    }
    resp
}

pub struct ServerHandles {
    https_handle: Handle,
    ui_handle: Handle,
    http_handle: Handle,
}

impl ServerHandles {
    pub fn graceful_shutdown(&self) {
        self.https_handle.graceful_shutdown(None);
        self.ui_handle.graceful_shutdown(None);
        self.http_handle.graceful_shutdown(None);
    }
}

fn probe_port_available(addr: SocketAddr, label: &str) -> Result<(), String> {
    match std::net::TcpListener::bind(addr) {
        Ok(listener) => {
            drop(listener);
            Ok(())
        }
        Err(err) => Err(format!(
            "{label} ({addr}) is already in use ({err}). Close any older Tether.exe / tether-host.exe from the system tray and relaunch."
        )),
    }
}

/// Starts LAN HTTPS (for browsers/iOS PWA), loopback HTTP (for the embedded Tauri UI),
/// and a LAN HTTP listener without admin/driver routes so the Android APK needs no Root CA.
pub async fn start_servers(state: Arc<AppState>) -> Result<ServerHandles, String> {
    let ips = state.current_lan_ips();
    let tls_files = ensure_tls_certs(&state.settings.certs_dir, &ips)?;
    // ring avoids aws-lc-sys C toolchain dependency on Windows.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let tls_config = RustlsConfig::from_pem_file(&tls_files.cert_path, &tls_files.key_path)
        .await
        .map_err(|e| format!("Failed loading TLS config: {e}"))?;

    let https_addr: SocketAddr = format!("{}:{}", state.settings.host, state.settings.port)
        .parse()
        .map_err(|e| format!("Invalid bind addr: {e}"))?;
    let ui_addr: SocketAddr = format!("127.0.0.1:{}", state.settings.local_ui_port)
        .parse()
        .map_err(|e| format!("Invalid UI bind addr: {e}"))?;
    let http_addr: SocketAddr = format!("{}:{}", state.settings.host, state.settings.http_port)
        .parse()
        .map_err(|e| format!("Invalid LAN HTTP bind addr: {e}"))?;

    probe_port_available(https_addr, "LAN HTTPS port")?;
    probe_port_available(ui_addr, "Local UI port")?;
    probe_port_available(http_addr, "LAN HTTP port")?;

    let app_https = build_router(Arc::clone(&state), true);
    let app_ui = build_router(Arc::clone(&state), true);
    let app_http = build_router(Arc::clone(&state), false);

    let https_handle = Handle::new();
    let ui_handle = Handle::new();
    let http_handle = Handle::new();
    let https_h = https_handle.clone();
    let ui_h = ui_handle.clone();
    let http_h = http_handle.clone();

    tokio::spawn(async move {
        info!("Tether LAN HTTPS ready on https://{https_addr}");
        if let Err(err) = axum_server::bind_rustls(https_addr, tls_config)
            .handle(https_h)
            .serve(app_https.into_make_service())
            .await
        {
            error!("HTTPS server exited: {err}");
        }
    });

    tokio::spawn(async move {
        info!("Tether local UI HTTP ready on http://{ui_addr}/host");
        if let Err(err) = axum_server::bind(ui_addr)
            .handle(ui_h)
            .serve(app_ui.into_make_service())
            .await
        {
            error!("Local UI server exited: {err}");
        }
    });

    tokio::spawn(async move {
        info!("Tether LAN HTTP ready on http://{http_addr}/play (APK no-CA mode)");
        if let Err(err) = axum_server::bind(http_addr)
            .handle(http_h)
            .serve(app_http.into_make_service())
            .await
        {
            error!("LAN HTTP server exited: {err}");
        }
    });

    Ok(ServerHandles {
        https_handle,
        ui_handle,
        http_handle,
    })
}
