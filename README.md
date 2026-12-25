# Tether

Local-first **Windows `.exe` host + Android `.apk` controller** for playing PC games from your phone over Wi-Fi or mobile hotspot — **zero accounts, zero cloud relay, built in Rust + Tauri v2**.

- **Downloads & Privacy Policy:** https://tetherio.pages.dev
- **Releases (`.exe` / NSIS / `.apk` / `SHA256SUMS.txt`):** https://github.com/FTS18/Tether/releases/latest

## What's Included

- **`Tether.exe` (Rust + Tauri v2):**
  - Virtual **Xbox 360** & extended **DualShock 4** (`DS4ReportEx` 63-byte gyro/accel/touchpad + rumble notifications) via ViGEmBus.
  - **`P1–P4` multi-player slot manager** with reserve-P1 and swap controls.
  - **Keyboard Splitter (Beta):** maps a second physical USB keyboard (`WASD`, `Arrows`, `J/K/L/I`, `Q/E`, `Shift/Space`, `Enter/Tab`) into a virtual `P2–P4` slot via Windows Raw Input (`Ctrl+Alt+Shift+K` panic unlock).
  - **Auto-matching game profiles** + local Windows WinRT OCR **Scan Controls**.
  - Low-latency LAN screen streaming (`ddagrab` + `h264_nvenc` / `gdigrab` + `libx264` `fmp4` + `mjpeg` fallback) & WASAPI loopback game audio.
  - Built-in **local LAN `/play` UI** (also usable from Safari/Chrome on iPhone or a guest laptop).
  - Monochrome **Dark / Light** boxy UI (`Anton` + `Space Grotesk` + `JetBrains Mono`).
- **`Tether.apk` (Capacitor Android):**
  - UDP auto-discovery (`45876`) + `tether://pair` QR deep-link pairing.
  - Display cutout (`shortEdges`) sticky immersive fullscreen landscape layout.
  - Compact mobile touch controls, **LOQ Precision Trackpad**, DS4 touchpad drag/click, and 6-axis gyro.
- **`site/` (Static Download & Privacy Site):**
  - Lightweight 5-file static landing page + privacy policy deployed to Cloudflare Pages (no Worker/DB backend).

## Local Development

```powershell
# Client UI (HMR on http://localhost:5173)
npm --prefix client install
npm --prefix client run dev

# Client verification
npm --prefix client run typecheck
npm --prefix client run lint
npm --prefix client test
npm --prefix client run build

# Rust Desktop Host tests & release binary
cargo test --manifest-path desktop/src-tauri/Cargo.toml
cargo build --manifest-path desktop/src-tauri/Cargo.toml --release
```

## License

MIT
