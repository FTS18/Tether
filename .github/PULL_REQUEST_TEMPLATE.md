## Summary
- What changed and why?

## Checks
- [ ] `npm --prefix client run typecheck && npm --prefix client run lint && npm --prefix client test`
- [ ] `node scripts/build-pages.mjs` (if UI/site changed)
- [ ] `cargo test --manifest-path desktop/src-tauri/Cargo.toml` (if Rust changed)
- [ ] No secrets, `.pem`/`.key` files, or build artifacts included
