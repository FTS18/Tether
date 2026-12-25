# Tether Release, Signing & Hosting Guide

## 1. NSIS Windows Installer
```powershell
cd desktop\src-tauri
npx @tauri-apps/cli@2 build --bundles nsis
```
Output: `desktop/src-tauri/target/release/bundle/nsis/Tether_0.2.0_x64-setup.exe`.

## 2. Optional Windows Code Signing (removes SmartScreen prompt)
Use Azure Trusted Signing (~$9.95/mo) or an OV/EV Authenticode certificate via environment variables — never commit keys or passwords:
- `SIGNTOOL_PATH`, `WINDOWS_CERT_THUMBPRINT` (or Azure Trusted Signing metadata JSON)
- Run `signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 Tether_0.2.0_x64-setup.exe`.

## 3. Tauri / GitHub Releases Auto-Updater Feed
1. Generate a signing keypair offline:
   ```powershell
   npx @tauri-apps/cli@2 signer generate -w ~/.tauri/tether.key
   ```
2. Put the **public** key in `tauri.conf.json` -> `plugins.updater.pubkey` and set `TAURI_SIGNING_PRIVATE_KEY` in CI secrets.
3. Upload `Tether_0.2.0_x64-setup.exe`, `.sig`, and `latest.json` to GitHub Releases.
4. Set `TETHER_UPDATE_FEED_URL=https://github.com/<owner>/<repo>/releases/latest/download/latest.json`.

## 4. Public Website (`site/` on Cloudflare Pages — $0/mo)
- Connect your repo to Cloudflare Pages with output directory `site` (no build command required).
- Update download links in `site/index.html` to point to your GitHub Releases or Cloudflare R2 bucket.

## 5. Optional WebRTC Signaling Worker (`signaling/` on Cloudflare Workers)
```powershell
cd signaling
npm install
npx wrangler deploy
```
Set `TETHER_SIGNALING_URL=wss://<worker>.workers.dev/ws` on the host. Add `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` as Wrangler secrets only if needed for strict carrier NATs.
