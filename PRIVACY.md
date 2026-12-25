# Privacy Policy

Tether is built **local-first** and **privacy-first**.

## What never leaves your network
- Live screen video frames and loopback audio
- Virtual Xbox 360 / DualShock 4 gamepad input events
- Local `Windows.Media.Ocr` scans and HUD prompt checks
- Custom button overrides (`user_bindings.json`) and TLS Root CA private keys (`*-key.pem`)

## What is collected
**Nothing.** Tether has no user accounts, no cloud database, no ad SDKs, and no telemetry.

## Optional external network calls
All external requests are strictly optional and user-configurable via `.env`:
- **Auto game lookup (`AUTO_LOOKUP_ENABLED=true`):** Sends the cleaned executable/game title (skipping browsers, editors, and system shells) once to the public PCGamingWiki API and caches results locally.
- **Vision OCR API (`VISION_API_PROVIDER=gemini|openai|ollama`):** Disabled by default (`none`). Only invoked if you supply your own API key or local Ollama endpoint.
- **Update check (`TETHER_UPDATE_FEED_URL`):** Only checks the feed URL you configure when you click **Check for Updates**.
- **Remote web relay (`TETHER_REMOTE_ENABLED`, default `true`):** Registers an ephemeral room on `tether-signaling.dubeyananay.workers.dev` (Cloudflare Workers + Durable Objects SQLite) storing only **SHA-256 token hashes** (`host`, `join`, `admin`), host name, and a bounded 50-row audit log (auto-purged after 24h idle). No accounts, ads, or persistent screen storage exist. Set `TETHER_REMOTE_ENABLED=false` for strict LAN-only operation.

Live copy: https://tetherio.pages.dev/privacy · Security policy: [SECURITY.md](SECURITY.md)
