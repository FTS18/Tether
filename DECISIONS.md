# Architecture Decisions

## 1. Universal Platform Naming
The directory stays `wwe-play` as requested, while the runtime application is named **Tether** because the engine targets any Windows game supporting XInput (Xbox 360) or DualShock 4 input.

## 2. Two-Process Local Architecture (FastAPI + Vite/React PWA)
- **Host server (`server/`)**: Python 3.12 with FastAPI, Pydantic v2, and WebSockets. Chosen for clean Windows integration (`ctypes` foreground window detection, `vgamepad` bindings to ViGEmBus) and straightforward Phase 2 integration with FFmpeg `ddagrab` + `h264_nvenc`.
- **Client (`client/`)**: React 19 + TypeScript (strict) + Tailwind CSS v4 + Vite. Served statically by FastAPI in production mode so phones connect to a single LAN origin with zero CORS friction.

## 3. Virtual Gamepad Driver Abstraction
`VirtualGamepad` defines a narrow interface implemented by:
- `ViGEmXbox360Driver` (`vgamepad.VX360Gamepad`)
- `ViGEmDualShock4Driver` (`vgamepad.VDS4Gamepad`)
- `NoopGamepadDriver` (tracks state without emitting OS input when ViGEmBus is absent)

This keeps slot management, WebSocket validation, and UI testing decoupled from kernel driver availability.

## 4. Profile Resolution Strategy
Foreground window title and executable basename are polled on a background task (default 1 Hz) and matched against built-in presets plus user-persisted bindings in `user_bindings.json`. Matching resolves both **virtual controller type** (`xbox360` or `ds4`) and **touch layout preset** (`standard`, `fighting`, `racing`, `retro`), so phones update glyphs and control geometry automatically when switching games.

## 5. Input Delivery Model
Touch clients send normalized input snapshots over WebSockets at a 60 Hz cap only when state changes (plus low-rate keepalive), keeping Wi-Fi traffic minimal during idle frames and preventing stuck inputs via server-side heartbeat timeouts that reset and unplug disconnected slots.

## 6. Streaming Transport (Phase 2)
- Uses a single lazy FFmpeg process (`ddagrab` + `h264_nvenc` ultra-low-latency CBR, falling back to `gdigrab+h264_nvenc` and `gdigrab+libx264`). It starts only when at least one viewer enables streaming and terminates immediately when the last viewer disconnects.
- Primary transport emits per-frame fragmented MP4 (`ftyp+moov` + `moof+mdat`) over `/ws/stream` for MSE / `ManagedMediaSource` playback over plain LAN HTTP (avoiding HTTPS-only WebCodecs restrictions and heavy WebRTC/PyAV dependencies).
- Late joiners receive the cached init segment and wait for the next sync (`IDR`) fragment extracted from `trun` sample flags; slow clients drop stale frames and resync on the next keyframe.
- Fallback transport exposes `/api/stream/mjpeg` for browsers without MSE H.264 support.

## 7. Phased Delivery
- **Phase 1**: Host server, ViGEmBus driver abstraction, auto-profile watcher, multi-player slot FSM, matte hardware controller PWA, host dashboard with QR pairing and live telemetry.
- **Phase 2**: Low-latency live screen streaming (`ddagrab` + `h264_nvenc` with `gdigrab`/`libx264` and MJPEG fallbacks) toggled per client with opacity control.
- **Phase 3**: Full PWA offline shell/service worker, Android APK wrapper (Capacitor/TWA), haptic feedback tuning, and optional gyro steering.

## 8. Native Rust + Tauri v2 Desktop Host (`desktop/src-tauri/`)
- Replaced the Python runtime requirement with a single ~13 MB stripped native Windows binary (`Tether.exe`) using `axum`, `tokio`, `vigem-client`, `windows-rs` (`Windows.Media.Ocr` directly with zero PowerShell spawn), `wasapi`, `rcgen` / `mkcert` multi-IP TLS, and Tauri v2 WebView2 system tray.
- Runs dual listeners: `0.0.0.0:8765` (HTTPS for LAN phones/PWA) and `127.0.0.1:8766` (loopback HTTP for the embedded WebView2 dashboard, avoiding local root CA prompts on new PCs).
- Serves frontend via priority chain: Vite HMR dev proxy (`127.0.0.1:5173` when dev workspace is active) → neighboring `client/dist/` disk hot-reload → embedded `rust-embed` bundle.

## 9. Production Discovery, Setup & Remote Play
- **LAN auto-discovery:** UDP broadcast beacon/probe on port `45876` paired with native Android Capacitor `TetherDiscoveryPlugin` and `tether://pair` deep links so phones never need manual IP entry.
- **Public website vs LAN:** Because public HTTPS origins (`*.pages.dev`) cannot directly hit unsigned `http://192.168.x.x` hosts (Mixed Content / Private Network Access), `site/` serves downloads and privacy docs while LAN pairing uses `tether://pair` / direct host HTTPS URL, and WAN remote play uses DTLS-encrypted WebRTC via the optional Cloudflare Workers Durable Objects signaling relay (`signaling/`).
- **Backup reference:** The earlier FastAPI implementation remains in `server/` alongside its pytest suite for parity comparison.

## 10. Hosted Web Preview, CI/CD & Public Android APK Builds
- **Hosted `/play/` preview (`scripts/build-pages.mjs`):** Cloudflare Pages combines `site/` with a static React build of `client/` (`VITE_BASE_PATH=/play/ VITE_HOSTED_WEB=1`) so visitors at `https://tetherio.pages.dev/play/` can test the real controller layouts immediately, jump directly to a PC's HTTPS LAN origin, or open `tether://pair` on Android.
- **Public APK CA separation:** The committed `network_security_config.xml` trusts only `system` and `user` CAs so public GitHub Release APKs build cleanly in CI and never bundle a developer's local Root CA (`-EmbedLocalCa` injects `tether_ca.pem` only for private LAN builds).
- **CI/CD (`.github/workflows/`):** `ci.yml` runs client/Pages, signaling TypeScript, Python backup (`ruff`, `mypy`, `pytest` on `windows-latest`), and Rust `cargo test` (`windows-latest`). `release.yml` builds Windows NSIS/exe, Android APK, and `SHA256SUMS.txt` on `v*` tags.

## 11. Live Public `/play/` & `/host/` Relay (Cloudflare Workers + DO SQLite)
- **Live signaling & room DB (`signaling/`):** Deployed to `tether-signaling.dubeyananay.workers.dev` using Durable Objects SQLite (`SignalRoom`) with separate SHA-256-hashed `host`, `player` (`join`), and `admin` tokens, constant-time verification, bounded 50-row audit trail, and 24h idle expiry alarm.
- **Zero-config outbound Rust bridge (`desktop/src-tauri/src/remote.rs`):** `Tether.exe` persists its room credentials in `data/remote_room.json` (gitignored), connects outbound over `wss://` (`rustls-tls-webpki-roots`), routes remote player inputs/rumble/profile sync directly through `BroadcastHub` and `SlotManager`, executes authenticated `admin_cmd` RPC calls (`remote_admin.rs`), and streams raw binary JPEG preview frames (`0x01` prefix) lazily on viewer demand.
- **Public web clients:** `scripts/build-pages.mjs` builds both `/play/` (`RemotePlayView` when `#room=...&t=...` is present, else `HostedPreviewView`) and `/host/` (`RemoteHostView` with authenticated token sign-in and live slot/profile/stream controls). Set `TETHER_REMOTE_ENABLED=true` (or click **Enable** in Pairing) to turn on cloud relay; defaults to `false` for strict LAN-only privacy.

## 12. Extended DS4 Driver, str0m P2P DataChannel & Legacy Server Removal
- **Extended DualShock 4 (`desktop/src-tauri/src/drivers/ds4_ex.rs`):** Implements the official `ViGEmBus v1.17+` `DS4_REPORT_EX` (63-byte report, 71-byte submit packet, 9-byte `DS4_TOUCH`) and `IOCTL_DS4_REQUEST_NOTIFICATION` rumble worker directly via `vigem_client::Client::as_raw_handle()`, unlocking 6-axis gyro/accelerometer (`DeviceMotionEvent`), DS4 touchpad coordinates/click, and rumble notifications. Falls back cleanly to standard `DS4Report` if extended init fails.
- **Native WebRTC P2P DataChannel (`desktop/src-tauri/src/webrtc_peer.rs`):** Uses `str0m 0.26` (Sans-IO DTLS + SCTP over UDP with `aws-lc-rs`) to accept browser SDP offers over `tether-signaling`, open an unordered/unreliable `gamepad` DataChannel for minimal input latency on LAN/direct NAT, and fall back transparently to the `wss://` relay behind strict symmetric NATs. Video over remote web currently continues using the binary JPEG preview relay.
## 13. Pure LAN Architecture (Cloud Relay & WebRTC WAN Removed)
- Removed `signaling/` (Cloudflare Workers + Durable Objects SQLite), `scripts/build-pages.mjs`, `remote.rs`, `remote_admin.rs`, `webrtc_peer.rs`, `stun.rs`, `streaming/h264.rs`, `routes_webrtc.rs`, the `str0m` crate, and all hosted `/play/` + `/host/` React views.
- Direct mobile hotspot / 5 GHz LAN delivers 1–3 ms input latency and smooth `fmp4` video + WASAPI audio without cloud hops, NAT traversal failures, or extra attack surface.
- `site/` remains strictly a lightweight 5-file static landing, download, and privacy policy site (`tetherio.pages.dev`).
- Release APKs build purely locally (no `CAP_SERVER_URL` dependency on Cloudflare Pages).

