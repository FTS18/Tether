import { readStorage, writeStorage } from "@/lib/storage";

const DEFAULT_PORT = 8765;
const LAST_HOST_KEY = "tether.last_host_url";
const HOST_PATTERN = /^[a-zA-Z0-9.-]+$/;

export interface DiscoveredHost {
  name: string;
  host: string;
  port: number;
  scheme: string;
  version?: string;
  pinRequired?: boolean;
}

interface CapacitorDiscoveryPlugin {
  discoverHosts: (opts?: { timeoutMs?: number }) => Promise<{ hosts?: DiscoveredHost[] }>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      TetherDiscovery?: CapacitorDiscoveryPlugin;
    };
  };
}

export function isNativeCapacitor(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
}

/** True when running from bundled APK assets rather than a live PC host origin. */
export function isBundledLocalOrigin(): boolean {
  if (!isNativeCapacitor()) return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function buildPlayUrl(host: string, port = DEFAULT_PORT, scheme: "http" | "https" = "https"): string {
  return `${scheme}://${host}:${port}/play`;
}

export function parseHostTarget(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;

  if (/^tether:\/\/pair/i.test(input)) {
    try {
      const parsed = new URL(input);
      const host = parsed.searchParams.get("host")?.trim() ?? "";
      if (!host || !HOST_PATTERN.test(host)) return null;
      const scheme = parsed.searchParams.get("scheme")?.toLowerCase() === "http" ? "http" : "https";
      const portRaw = parsed.searchParams.get("port")?.trim();
      const port = portRaw ? parseValidPort(portRaw) : DEFAULT_PORT;
      if (port === null) return null;
      return buildPlayUrl(host, port, scheme);
    } catch {
      return null;
    }
  }

  if (/^https?:\/\//i.test(input)) {
    try {
      const parsed = new URL(input);
      if (!parsed.hostname || !HOST_PATTERN.test(parsed.hostname)) return null;
      if (parsed.pathname === "/" || parsed.pathname === "") {
        parsed.pathname = "/play";
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  // Reject any non-http scheme (e.g., ftp://, javascript:).
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) || /^javascript:/i.test(input)) {
    return null;
  }

  const candidate = input.replace(/\/.*$/, "");
  const [hostPart, portPart] = candidate.split(":");
  const host = hostPart?.trim() ?? "";
  if (!host || !HOST_PATTERN.test(host)) return null;
  if (candidate.split(":").length > 2) return null;
  const port = portPart ? parseValidPort(portPart.trim()) : DEFAULT_PORT;
  if (port === null) return null;
  return buildPlayUrl(host, port, "https");
}

function parseValidPort(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

export async function discoverLanHosts(timeoutMs = 1400): Promise<DiscoveredHost[]> {
  const plugin = (window as CapacitorWindow).Capacitor?.Plugins?.TetherDiscovery;
  if (plugin?.discoverHosts) {
    const res = await plugin.discoverHosts({ timeoutMs });
    return Array.isArray(res.hosts) ? res.hosts : [];
  }
  if (isBundledLocalOrigin()) {
    throw new Error("Wi-Fi discovery plugin unavailable. Scan QR or enter PC IP.");
  }
  const resp = await fetch("/api/discovery/hosts");
  if (!resp.ok) throw new Error("Discovery unavailable in browser.");
  const data = (await resp.json()) as { hosts?: DiscoveredHost[] };
  return Array.isArray(data.hosts) ? data.hosts : [];
}

export function saveLastHost(url: string): void {
  writeStorage(LAST_HOST_KEY, url);
}

export function getLastHost(): string | null {
  const saved = readStorage(LAST_HOST_KEY);
  return saved ? parseHostTarget(saved) : null;
}

export function navigateToHost(url: string): void {
  saveLastHost(url);
  window.location.href = url;
}
