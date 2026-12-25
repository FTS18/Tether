# Tether Release, Signing & Hosting Guide

## 1. Automated GitHub Releases (`release.yml`)
Push a version tag (`v0.2.0`, `v0.2.1`, etc.) or trigger **Actions → Release** manually:
```powershell
git tag v0.2.0
git push origin v0.2.0
```
The workflow builds on GitHub runners and uploads:
- `Tether_<version>_x64-setup.exe` (NSIS installer)
- `Tether.exe` (portable Windows binary)
- `Tether-<tag>.apk` (Android APK defaulting to `https://tetherio.pages.dev/play`)
- `SHA256SUMS.txt` (SHA-256 verification checksums)

## 2. Local NSIS Installer Build
```powershell
cd desktop\src-tauri
npx @tauri-apps/cli@2 build --bundles nsis --no-sign
```
Output: `desktop/src-tauri/target/release/bundle/nsis/Tether_0.2.0_x64-setup.exe`.

## 3. Windows Code Signing (Optional — removes SmartScreen prompt)
- **Free OSS option:** Apply to [SignPath Foundation](https://signpath.org/) once public release builds run via GitHub Actions.
- **Paid option:** Azure Trusted Signing (~$9.95/mo) or an OV/EV Authenticode cert supplied via CI secrets (`SIGNTOOL_PATH`, `WINDOWS_CERT_THUMBPRINT`). Never commit keys or passwords.

## 4. Android Release Keystore (for in-place updates)
Generate a keystore offline and store it only in GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) so future APK builds upgrade cleanly without uninstalling.

## 5. Tauri Auto-Updater Feed
1. Generate an Ed25519 keypair offline:
   ```powershell
   npx @tauri-apps/cli@2 signer generate -w ~/.tauri/tether.key
   ```
2. Add the **public** key to `desktop/src-tauri/tauri.conf.json` → `plugins.updater.pubkey` and set `TAURI_SIGNING_PRIVATE_KEY` in GitHub Secrets.
3. Upload `.sig` and `latest.json` alongside the installer in Releases.
4. Set `TETHER_UPDATE_FEED_URL=https://github.com/FTS18/Tether/releases/latest/download/latest.json`.

## 6. Website & Web Controller (`https://tetherio.pages.dev`)
Connected directly to `FTS18/Tether` on Cloudflare Pages:
- **Production branch:** `main`
- **Build command:** `node scripts/build-pages.mjs`
- **Build output directory:** `dist-pages`

`scripts/build-pages.mjs` combines `site/` (landing, privacy policy, `og-image.png`) with the hosted React controller preview at `/play/`.

## 7. Optional WebRTC Signaling Worker (`signaling/`)
```powershell
cd signaling
npm install
npx wrangler deploy
```
Set `TETHER_SIGNALING_URL=wss://<worker>.workers.dev/ws` on the host (and `VITE_SIGNALING_URL` on Cloudflare Pages if enabling web room pairing). Add `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` as Wrangler secrets only if needed for strict NATs.
