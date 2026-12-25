const HOST_REGEX = /^[a-zA-Z0-9.-]+$/;

export const DEFAULT_LAN_HOST = "192.168.1.2:8765";

export interface ParsedLanTarget {
  url: string;
  deepLink: string;
  hostname: string;
  port: number;
  scheme: "http" | "https";
}

export function parseLanTarget(raw: string): ParsedLanTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasHttpScheme = /^https?:\/\//i.test(trimmed);
  if (!hasHttpScheme) {
    // Reject explicit non-http(s) schemes (ftp://, javascript:, etc.) while allowing host:port.
    if (trimmed.includes("://")) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+(?:\/|$))/.test(trimmed)) return null;
  }
  const normalized = hasHttpScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!HOST_REGEX.test(parsed.hostname)) return null;
    const port = parsed.port || "8765";
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    const scheme: "http" | "https" = parsed.protocol === "http:" ? "http" : "https";
    return {
      url: `${scheme}://${parsed.hostname}:${portNum}/play`,
      deepLink: `tether://pair?host=${encodeURIComponent(parsed.hostname)}&port=${portNum}&scheme=${scheme}`,
      hostname: parsed.hostname,
      port: portNum,
      scheme,
    };
  } catch {
    return null;
  }
}

export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to selection copy for restricted WebViews.
    }
  }
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand("copy");
  el.remove();
  return ok;
}
