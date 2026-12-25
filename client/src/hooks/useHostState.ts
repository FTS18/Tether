import { useEffect, useState } from "react";
import { buildWsUrl } from "@/lib/apiClient";
import { hostStateSchema } from "@/lib/schemas";
import type { HostConnectionState, HostStateSnapshot } from "@/types/session";

const MAX_BACKOFF_MS = 5000;

export function useHostState() {
  const [snapshot, setSnapshot] = useState<HostStateSnapshot | null>(null);
  const [connection, setConnection] = useState<HostConnectionState>({ kind: "connecting" });

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setConnection(attempt === 0 ? { kind: "connecting" } : { kind: "reconnecting", attempt });

      ws = new WebSocket(buildWsUrl("/ws/host"));

      ws.onopen = () => {
        attempt = 0;
        setConnection({ kind: "live" });
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        try {
          const parsed = hostStateSchema.parse(JSON.parse(event.data));
          setSnapshot(parsed);
        } catch (err) {
          setConnection({
            kind: "error",
            message: err instanceof Error ? err.message : "Invalid host snapshot.",
          });
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        attempt += 1;
        const delay = Math.min(400 * attempt, MAX_BACKOFF_MS);
        setConnection({ kind: "reconnecting", attempt });
        retryTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
    };
  }, []);

  return { snapshot, connection };
}
