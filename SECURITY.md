# Security Policy

## Supported Versions
Active development targets the `0.2.x` native Rust + Tauri v2 desktop host and matching `client/` web/Android app.

## Local TLS & Private Keys
- **Never share or commit `rootCA-key.pem` or `tether-key.pem`.** Both are ignored by `.gitignore`.
- Only the public Root CA certificate (`tether-rootCA.pem`) should ever be installed on client devices or embedded in an APK.

## LAN & Input Safety
- Enable **Join PIN** (`JOIN_PIN` or Host Dashboard → Pairing) on shared Wi-Fi networks; PIN enforcement protects both `/ws/controller` and `/ws/input`.
- Auto-detected or OCR-extracted combos are placed in `pendingMacros` and never fire until explicitly approved.
- Disk asset serving canonicalizes requested paths and blocks directory traversal outside `client/dist/`.

## Reporting a Vulnerability
Open a private security advisory at https://github.com/FTS18/Tether/security/advisories/new (do not post exploit steps, private keys, or credentials in public issues).
