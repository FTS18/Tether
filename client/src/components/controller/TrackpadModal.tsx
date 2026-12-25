import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, MousePointerClick, Volume2, VolumeX, X } from "lucide-react";
import { buildWsUrl } from "@/lib/apiClient";
import { Button } from "@/components/ui/Button";

interface TrackpadModalProps {
  pin: string;
  onClose: () => void;
}

const HOTKEYS: Array<{ key: string; label: string }> = [
  { key: "esc", label: "Esc" },
  { key: "enter", label: "Enter" },
  { key: "space", label: "Space" },
  { key: "tab", label: "Tab" },
  { key: "backspace", label: "Back" },
  { key: "alt_tab", label: "Alt+Tab" },
  { key: "win", label: "Win" },
];

export function TrackpadModal({ pin, onClose }: TrackpadModalProps) {
  const wsRef = useRef<WebSocket | null>(null);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const query = pin ? `?pin=${encodeURIComponent(pin)}` : "";
    const ws = new WebSocket(buildWsUrl(`/ws/input${query}`));
    wsRef.current = ws;
    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [pin]);

  const send = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Remote trackpad and hotkeys"
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-(--bg-canvas)/95 p-3 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Trackpad &amp; Hotkeys
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Drag to move mouse on PC, tap buttons to click or trigger shortcuts.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close trackpad">
          <X className="h-4 w-4" strokeWidth={1.5} />
          Close
        </Button>
      </div>

      <div
        className="pad-surface hw-card flex flex-1 items-center justify-center rounded-(--radius-card)"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          lastPosRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const prev = lastPosRef.current;
          if (!prev) return;
          const dx = Math.round((e.clientX - prev.x) * 1.6);
          const dy = Math.round((e.clientY - prev.y) * 1.6);
          lastPosRef.current = { x: e.clientX, y: e.clientY };
          if (dx !== 0 || dy !== 0) {
            send({ type: "move", dx, dy });
          }
        }}
        onPointerUp={() => {
          lastPosRef.current = null;
        }}
        onPointerCancel={() => {
          lastPosRef.current = null;
        }}
      >
        <div className="flex flex-col items-center gap-2 text-(--text-muted)">
          <MousePointerClick className="h-7 w-7" strokeWidth={1.5} />
          <span className="font-mono text-(length:--text-xs) uppercase tracking-widest">
            Touch Surface
          </span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <Button variant="surface" onClick={() => send({ type: "click", button: "left" })}>
          Left Click
        </Button>
        <Button variant="surface" onClick={() => send({ type: "click", button: "right" })}>
          Right Click
        </Button>
        <Button variant="ghost" onClick={() => send({ type: "scroll", delta: 120 })}>
          <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
          Scroll
        </Button>
        <Button variant="ghost" onClick={() => send({ type: "scroll", delta: -120 })}>
          <ArrowDown className="h-4 w-4" strokeWidth={1.5} />
          Scroll
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {HOTKEYS.map((hk) => (
          <Button
            key={hk.key}
            variant="ghost"
            size="sm"
            onClick={() => send({ type: "hotkey", key: hk.key })}
          >
            {hk.label}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          aria-label="Volume down"
          onClick={() => send({ type: "hotkey", key: "vol_down" })}
        >
          Vol-
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Volume up"
          onClick={() => send({ type: "hotkey", key: "vol_up" })}
        >
          <Volume2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          Vol+
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Mute volume"
          onClick={() => send({ type: "hotkey", key: "vol_mute" })}
        >
          <VolumeX className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
      </div>
    </div>
  );
}
