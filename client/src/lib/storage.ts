const CLIENT_ID_KEY = "tether.client_id";
const CLIENT_LABEL_KEY = "tether.client_label";

export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable in private/sandboxed mobile browsers.
  }
}

export function getOrCreateClientId(): string {
  const existing = readStorage(CLIENT_ID_KEY);
  if (existing && existing.length >= 6) {
    return existing;
  }
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  const generated = `pad-${random}`;
  writeStorage(CLIENT_ID_KEY, generated);
  return generated;
}

export function getClientLabel(): string {
  const saved = readStorage(CLIENT_LABEL_KEY);
  if (saved && saved.trim()) {
    return saved.trim();
  }
  return detectDefaultLabel();
}

export function setClientLabel(label: string): void {
  const trimmed = label.trim().slice(0, 40);
  if (trimmed) {
    writeStorage(CLIENT_LABEL_KEY, trimmed);
  }
}

function detectDefaultLabel(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/iPhone/i.test(ua)) return "iPhone Pad";
  if (/iPad/i.test(ua)) return "iPad Pad";
  if (/Android/i.test(ua)) return "Android Pad";
  return "Browser Pad";
}
