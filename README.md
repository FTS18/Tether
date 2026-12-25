# Tether

Universal, local-first virtual controller host and mobile gamepad for Windows. Built in **Rust + Tauri v2** (~13 MB standalone `.exe` (3.8 MiB NSIS installer)) with a **React 19 + TypeScript** controller UI, **Android APK**, and zero-account privacy model.

## Quick Start (Recommended — Native Desktop App)
Double-click **Tether** on your Desktop (or run `Tether.exe`).
- Runs silently in the Windows system tray (closing the window keeps phones connected).
- First launch **Setup & Privacy** card checks **ViGEmBus**, **FFmpeg**, **Firewall (TCP 8765)**, **Local HTTPS CA**, and **Updates**.
- Use **Tray → Copy Phone URL** or scan the **Browser URL** / **APK Deep-Link (`tether://pair`)** QR code.

## Project Layout
- `desktop/src-tauri/` — Native Rust + Tauri v2 host (`axum`, `vigem-client`, native WinRT OCR, `wasapi`, FFmpeg fMP4/MJPEG, UDP auto-discovery, WebRTC signaling)
- `client/` — React 19 + Tailwind v4 controller/host UI + Capacitor Android APK (`client/android/`)
- `site/` — Static landing & download website ready for Cloudflare Pages (`$0/mo`)
- `signaling/` — Optional Cloudflare Workers + Durable Objects WebRTC signaling relay for remote WAN play
- `server/` — Original Python FastAPI host kept as backup/reference
- `PRIVACY.md`, `SECURITY.md`, `LICENSE`, `scripts/release-guide.md`

## Dev Mode (True Vite Auto-HMR)
1. Start `Tether.exe`.
2. In `client/`, run `npm run dev`.
`Tether.exe` automatically proxies non-API HTTP & HMR WebSockets to `http://127.0.0.1:5173`, giving ~50 ms React HMR on **both** the Desktop WebView2 window and connected Android phones over HTTPS.

## Build Checks
- Rust tests: `cd desktop/src-tauri && cargo test`
- NSIS Installer: `cd desktop/src-tauri && npx @tauri-apps/cli@2 build --bundles nsis`
- Client checks: `cd client && npm run typecheck && npm run lint && npm test && npm run build`
- Android APK: `.\scripts\build-android-apk.ps1 -HostUrl 'https://<lan-ip>:8765/play'`
- Release/signing/Cloudflare guide: [scripts/release-guide.md](scripts/release-guide.md)

## Security & Privacy
See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md). Never commit or share `certs/tether-key.pem` or `*-rootCA-key.pem`.
