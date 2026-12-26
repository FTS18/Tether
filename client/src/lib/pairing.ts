import { setApiBaseUrl } from "@/lib/apiClient";
import { readStorage, writeStorage } from "@/lib/storage";

export const DEFAULT_HTTPS_PORT = 8765;
export const DEFAULT_HTTP_PORT = 8767;
const LAST_HOST_KEY = "tether.last_host_url";
const HOST_PATTERN = /^[a-zA-Z0-9.-]+$/;

export interface DiscoveredHost {
  name: string;
  host: string;
  port: number;
  httpPort?: number;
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

export function buildPlayUrl(host: string, port = DEFAULT_HTTPS_PORT, scheme: "http" | "https" = "https"): string {
  return `${scheme}://${host}:${port}/play`;
}

export function buildApiBase(host: string, port = DEFAULT_HTTP_PORT, scheme: "http" | "https" = "http"): string {
  return `${scheme}://${host}:${port}`;
}

export function resolveDiscoveredBase(item: DiscoveredHost, preferHttp: boolean): string {
  if (preferHttp && item.httpPort && item.httpPort >= 1 && item.httpPort <= 65535) {
    return buildApiBase(item.host, item.httpPort, "http");
  }
  const scheme = item.scheme === "http" ? "http" : "https";
  return buildApiBase(item.host, item.port, scheme);
}

export function parseHostTarget(raw: string, preferHttp = false): string | null {
  const input = raw.trim();
  if (!input) return null;

  if (/^tether:\/\/pair/i.test(input)) {
    try {
      const parsed = new URL(input);
      const host = parsed.searchParams.get("host")?.trim() ?? "";
      if (!host || !HOST_PATTERN.test(host)) return null;
      const scheme = parsed.searchParams.get("scheme")?.toLowerCase() === "http" ? "http" : "https";
      const portRaw = parsed.searchParams.get("port")?.trim();
      const defaultPort = scheme === "http" ? DEFAULT_HTTP_PORT : DEFAULT_HTTPS_PORT;
      const port = portRaw ? parseValidPort(portRaw) : defaultPort;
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

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) || /^javascript:/i.test(input)) {
    return null;
  }

  const candidate = input.replace(/\/.*$/, "");
  const [hostPart, portPart] = candidate.split(":");
  const host = hostPart?.trim() ?? "";
  if (!host || !HOST_PATTERN.test(host)) return null;
  if (candidate.split(":").length > 2) return null;
  const scheme: "http" | "https" = preferHttp ? "http" : "https";
  const defaultPort = preferHttp ? DEFAULT_HTTP_PORT : DEFAULT_HTTPS_PORT;
  const port = portPart ? parseValidPort(portPart.trim()) : defaultPort;
  if (port === null) return null;
  return buildPlayUrl(host, port, scheme);
}

export function extractApiBase(targetUrl: string): string | null {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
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

export function getLastHost(preferHttp = false): string | null {
  const saved = readStorage(LAST_HOST_KEY);
  return saved ? parseHostTarget(saved, preferHttp) : null;
}

export function connectToHost(targetUrl: string, onPaired?: (apiBase: string) => void): void {
  const apiBase = extractApiBase(targetUrl);
  if (isBundledLocalOrigin() && apiBase) {
    saveLastHost(apiBase);
    setApiBaseUrl(apiBase);
    onPaired?.(apiBase);
    return;
  }
  saveLastHost(targetUrl);
  window.location.href = targetUrl;
}
