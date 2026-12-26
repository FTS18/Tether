import type { z } from "zod";

const API_TIMEOUT_MS = 8000;
const ENV_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "";
const PAIRED_BASE_KEY = "tether.paired_host_base";

let runtimeBaseUrl: string | null = null;

function createTraceId(): string {
  return Math.random().toString(16).slice(2, 14).padEnd(12, "0");
}

function readPersistedBase(): string {
  if (runtimeBaseUrl !== null) return runtimeBaseUrl;
  try {
    const saved = window.localStorage.getItem(PAIRED_BASE_KEY)?.trim() ?? "";
    runtimeBaseUrl = saved.replace(/\/+$/, "");
  } catch {
    runtimeBaseUrl = "";
  }
  return runtimeBaseUrl;
}

export function setApiBaseUrl(url: string | null): void {
  const normalized = (url ?? "").trim().replace(/\/+$/, "");
  runtimeBaseUrl = normalized;
  try {
    if (normalized) {
      window.localStorage.setItem(PAIRED_BASE_KEY, normalized);
    } else {
      window.localStorage.removeItem(PAIRED_BASE_KEY);
    }
  } catch {
    // Storage may be unavailable in restricted WebViews.
  }
}

export function getApiBaseUrl(): string {
  if (ENV_BASE_URL) return ENV_BASE_URL.replace(/\/+$/, "");
  if (typeof window === "undefined") return "";
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const host = window.location.hostname;
  if (cap?.isNativePlatform?.() && (host === "localhost" || host === "127.0.0.1")) {
    return readPersistedBase();
  }
  return "";
}

export async function requestJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const baseUrl = getApiBaseUrl();

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-trace-id": createTraceId(),
        ...init?.headers,
      },
    });

    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const body = (await response.json()) as {
          error?: { message?: string };
          detail?: string;
        };
        detail = body.error?.message ?? body.detail ?? detail;
      } catch {
        // Keep status message if error body is non-JSON.
      }
      throw new Error(detail);
    }

    const payload: unknown = await response.json();
    return schema.parse(payload);
  } finally {
    window.clearTimeout(timer);
  }
}

export function buildHttpUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

export function buildWsUrl(path: string): string {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    const parsed = new URL(baseUrl);
    const proto = parsed.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${parsed.host}${path}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}`;
}
