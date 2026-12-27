# Android Release Signing (In-Place APK Updates)

Without a persistent signing key, each CI build produces a debug-signed APK and Android requires uninstalling the previous build before updating. Once you add these 4 GitHub repository secrets, `release.yml` switches automatically to `assembleRelease`:

1. Generate a keystore locally (never commit the `.jks` file):
   ```powershell
   keytool -genkeypair -v -keystore tether-release.jks -alias tether -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Base64-encode it:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("tether-release.jks")) | Set-Clipboard
   ```
3. Under **GitHub Repo → Settings → Secrets and variables → Actions**, add:
   - `ANDROID_KEYSTORE_BASE64` — pasted base64 string
   - `ANDROID_KEYSTORE_PASSWORD` — keystore password
   - `ANDROID_KEY_ALIAS` — `tether`
   - `ANDROID_KEY_PASSWORD` — key password
4. Delete or move `tether-release.jks` into a safe offline backup.
