# Contributing to Tether

Thanks for contributing. Keep changes focused, strictly typed, and free of secrets or build artifacts.

## Prerequisites
- **Client & Pages:** Node.js 22+
- **Windows Host:** Rust stable, Visual Studio C++ Build Tools, WebView2 runtime, ViGEmBus (for virtual gamepad testing)
- **Android APK:** Android Studio JBR (JDK 21) and Android SDK
- **Legacy Python Reference (`server/`):** Python 3.12 (Windows only for `vgamepad` / `PyAudioWPatch`)

## Local Development (Hot Reload)
1. Run `Tether.exe` (or `cargo run --manifest-path desktop/src-tauri/Cargo.toml`).
2. Start Vite in `client/`:
   ```powershell
   cd client
   npm install
   npm run dev
   ```
   `Tether.exe` proxies HTTP and HMR WebSockets to `http://127.0.0.1:5173`.

## Verification Commands
```powershell
# Client + hosted Pages output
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

## Contributing a Game Profile
Open a [Game Profile Request](https://github.com/FTS18/Tether/issues/new?template=game_profile.yml) or add a preset to `server/app/data/default_profiles.json` and keep auto-generated macros in `pendingMacros` rather than enabling them automatically.

## Security
Never commit `.env`, `certs/`, `*.pem`, `*.key`, or compiled binaries. Report vulnerabilities privately via [GitHub Security Advisories](https://github.com/FTS18/Tether/security/advisories/new).
