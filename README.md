<p align="center">
  <img src="site/og-image.png" alt="Tether — Local-First PC Controller & Streaming" width="100%" />
</p>

# Tether

[![CI](https://github.com/FTS18/Tether/actions/workflows/ci.yml/badge.svg)](https://github.com/FTS18/Tether/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/FTS18/Tether?label=release)](https://github.com/FTS18/Tether/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-5ca9e6.svg)](LICENSE)
[![Website](https://img.shields.io/badge/web-tetherio.pages.dev-5ec28f.svg)](https://tetherio.pages.dev)

Universal, local-first virtual controller host and mobile gamepad for Windows. Turn phones on your Wi-Fi into real virtual **Xbox 360** or **DualShock 4** controllers with optional hardware-accelerated screen streaming, WASAPI loopback audio, and automatic per-game control labels.

- **Website:** https://tetherio.pages.dev
- **Play on Web:** https://tetherio.pages.dev/play/ *(scan the **Public Web** QR from `Tether.exe` for live play anywhere, or use preview mode)*
- **Remote Host Dashboard:** https://tetherio.pages.dev/host/ *(paste your Room Code + Admin Token from `Tether.exe`)*
- **Relay Worker (Cloudflare DO SQLite):** `https://tether-signaling.dubeyananay.workers.dev`
- **Downloads & Checksums:** https://github.com/FTS18/Tether/releases/latest
- **Privacy Policy:** [PRIVACY.md](PRIVACY.md) · https://tetherio.pages.dev/privacy

## Quick Start (Windows Host)
1. Download `Tether_0.2.0_x64-setup.exe` (3.8 MiB NSIS installer) or portable `Tether.exe` (~13 MB) from [Releases](https://github.com/FTS18/Tether/releases/latest).
2. If Windows SmartScreen warns on an unsigned build, click **More info → Run anyway** (verify against `SHA256SUMS.txt`).
3. On first launch, check the **Setup & Privacy** card for **ViGEmBus**, **FFmpeg**, **Firewall (TCP 8765)**, and **Local HTTPS CA**.
4. Set your home Wi-Fi profile to **Private** and click **Allow LAN Port (Admin)** in the tray (or Setup card) so phones can reach TCP `8765` and UDP `45876`.
5. Pair your phone via **Find Host PCs on Wi-Fi** (Android APK), **`tether://pair`** QR code, or the laptop's direct HTTPS URL (`https://<lan-ip>:8765/play`).

## Pairing Modes (Why Public Sites Don't Connect to LAN Directly)
Browsers block public `https://` pages from calling unsigned `http://` or self-signed `wss://192.168.x.x` LAN hosts (Mixed Content + Private Network Access). Tether uses three modes:
1. **Android APK (`tether://pair` / UDP `45876`):** one-tap LAN discovery and pairing with zero cert warnings.
2. **Direct Host HTTPS URL (`https://<lan-ip>:8765/play`):** served straight from your PC offline for iOS/Android PWA browsers.
3. **Public Web Relay (`/play/` & `/host/`):** scan the **Public Web** QR from `Tether.exe` to play at [tetherio.pages.dev/play/](https://tetherio.pages.dev/play/) or manage seats at [tetherio.pages.dev/host/](https://tetherio.pages.dev/host/) via Cloudflare Durable Objects SQLite (token-authenticated; set `TETHER_REMOTE_ENABLED=false` for strict LAN-only mode).

## Repository Layout
| Path | Purpose |
| --- | --- |
| `desktop/src-tauri/` | Native Rust + Tauri v2 Windows host (`axum`, `vigem-client`, WinRT OCR, `wasapi`, FFmpeg fMP4/MJPEG, UDP discovery, `/ws/webrtc` relay) |
| `client/` | React 19 + TypeScript + Tailwind v4 controller/host UI + Capacitor Android APK (`client/android/`) |
| `site/` | Static landing page, privacy policy, and `og-image.png` deployed automatically via Cloudflare Pages |
| `signaling/` | Optional Cloudflare Workers + Durable Objects WebRTC signaling relay |
| `scripts/` | Build scripts (`build-pages.mjs`, `build-android-apk.ps1`), firewall/TLS helpers, and [release-guide.md](scripts/release-guide.md) |
| `server/` | Earlier Python FastAPI implementation kept as a reference alongside its `pytest` suite |

## Development & Hot Reload
```powershell
# 1. Start the native host
.\Tether.exe

# 2. Start Vite HMR in client/ (proxies through Tether.exe on LAN HTTPS + WebView2)
cd client
npm install
npm run dev
```

## Verification Commands
```powershell
# Client & Cloudflare Pages bundle
npm --prefix client run typecheck
npm --prefix client run lint
npm --prefix client test
npm --prefix client run build
node scripts/build-pages.mjs

# Rust desktop host
cargo test --manifest-path desktop/src-tauri/Cargo.toml

# Signaling Worker
cd signaling && npm install && npx tsc --noEmit

# Python backup server (Windows)
cd server && pytest
```

## Documentation
- [CONTRIBUTING.md](CONTRIBUTING.md) — local setup, tests, and game profile submissions
- [DECISIONS.md](DECISIONS.md) — architecture and protocol decisions
- [PRIVACY.md](PRIVACY.md) — local-first data model and optional outbound requests
- [SECURITY.md](SECURITY.md) — TLS key handling, PIN protection, and private advisories
- [scripts/release-guide.md](scripts/release-guide.md) — installers, code signing, auto-updater keys, SignPath, and Cloudflare deployment

## License
[MIT](LICENSE) — © 2026 Tether Contributors.
