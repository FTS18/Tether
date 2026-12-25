import type { z } from "zod";

const API_TIMEOUT_MS = 8000;
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "";

function createTraceId(): string {
  return Math.random().toString(16).slice(2, 14).padEnd(12, "0");
}

export async function requestJson<T>(
  path: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  init?: RequestInit,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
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
  return `${BASE_URL}${path}`;
}

export function buildWsUrl(path: string): string {
  if (BASE_URL) {
    const parsed = new URL(BASE_URL);
    const proto = parsed.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${parsed.host}${path}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}`;
}
