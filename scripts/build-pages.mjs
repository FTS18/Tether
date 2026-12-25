import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = path.join(rootDir, "client");
const siteDir = path.join(rootDir, "site");
const outDir = path.join(rootDir, "dist-pages");
const playOutDir = path.join(outDir, "play");

function run(cmd, args, cwd, extraEnv = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (!fs.existsSync(path.join(clientDir, "node_modules"))) {
  run("npm", ["ci", "--no-audit", "--no-fund"], clientDir);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.cpSync(siteDir, outDir, { recursive: true });

run("npx", ["vite", "build", "--outDir", playOutDir], clientDir, {
  VITE_BASE_PATH: "/play/",
  VITE_HOSTED_WEB: "1",
});

// Rewrite manifest URLs for the /play/ subpath without mutating the LAN/APK manifest.
const manifestPath = path.join(playOutDir, "manifest.webmanifest");
if (fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.id = "/play/";
  manifest.start_url = "/play/";
  manifest.scope = "/play/";
  if (Array.isArray(manifest.icons)) {
    manifest.icons = manifest.icons.map((icon) => ({
      ...icon,
      src: typeof icon.src === "string" && icon.src.startsWith("/")
        ? `/play${icon.src}`
        : icon.src,
    }));
  }
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

// Cloudflare Pages automatically serves /play/index.html for /play without wildcard loop rules.
fs.writeFileSync(
  path.join(outDir, "_redirects"),
  "",
  "utf8",
);

fs.writeFileSync(
  path.join(outDir, "_headers"),
  [
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=()",
    "",
  ].join("\n"),
  "utf8",
);

console.log(`Built Cloudflare Pages output at ${outDir}`);
