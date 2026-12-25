import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLoqTrackpad } from "@/hooks/useLoqTrackpad";
import { buildWsUrl } from "@/lib/apiClient";
import { triggerHaptic } from "@/lib/haptics";
import { readStorage, writeStorage } from "@/lib/storage";
import type { MouseButtonName, TrackpadCommand, TrackpadHotkey } from "@/lib/trackpadMath";

interface TrackpadModalProps {
  pin: string;
  customSend?: (payload: TrackpadCommand) => void;
  streamActive?: boolean;
  onClose: () => void;
}

const PREFS_KEY = "tether.trackpad.prefs";
const HOTKEYS: Array<{ key: TrackpadHotkey; label: string }> = [
  { key: "esc", label: "Esc" },
  { key: "enter", label: "Enter" },
  { key: "space", label: "Space" },
  { key: "tab", label: "Tab" },
  { key: "alt_tab", label: "Alt+Tab" },
  { key: "task_view", label: "Tasks" },
  { key: "show_desktop", label: "Desktop" },
  { key: "win", label: "Win" },
];

function loadPrefs(): { sensitivity: number; naturalScroll: boolean; multiFinger: boolean } {
  const raw = readStorage(PREFS_KEY);
  if (!raw) return { sensitivity: 1.6, naturalScroll: true, multiFinger: false };
  try {
    const parsed = JSON.parse(raw) as Partial<{
      sensitivity: number;
      naturalScroll: boolean;
      multiFinger: boolean;
    }>;
    return {
      sensitivity:
        typeof parsed.sensitivity === "number"
          ? Math.min(3, Math.max(0.8, parsed.sensitivity))
          : 1.6,
      naturalScroll: typeof parsed.naturalScroll === "boolean" ? parsed.naturalScroll : true,
      // Default off on phones so Android 3-finger screenshot gestures don't collide.
      multiFinger: typeof parsed.multiFinger === "boolean" ? parsed.multiFinger : false,
    };
  } catch {
    return { sensitivity: 1.6, naturalScroll: true, multiFinger: false };
  }
}

export function TrackpadModal({
  pin,
  customSend,
  streamActive = false,
  onClose,
}: TrackpadModalProps) {
  const wsRef = useRef<WebSocket | null>(null);
  const initial = loadPrefs();
  const [sensitivity, setSensitivity] = useState(initial.sensitivity);
  const [naturalScroll, setNaturalScroll] = useState(initial.naturalScroll);
  const [multiFinger, setMultiFinger] = useState(initial.multiFinger);
  const [gestureLabel, setGestureLabel] = useState("120×75mm LOQ · 16:10");
  const [leftHeld, setLeftHeld] = useState(false);
  const [rightHeld, setRightHeld] = useState(false);

  useEffect(() => {
    writeStorage(PREFS_KEY, JSON.stringify({ sensitivity, naturalScroll, multiFinger }));
  }, [sensitivity, naturalScroll, multiFinger]);

  useEffect(() => {
    if (customSend) return;
    const query = pin ? `?pin=${encodeURIComponent(pin)}` : "";
    const ws = new WebSocket(buildWsUrl(`/ws/input${query}`));
    wsRef.current = ws;
    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [pin, customSend]);

  const send = useCallback(
    (payload: TrackpadCommand) => {
      if (customSend) {
        customSend(payload);
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    },
    [customSend],
  );

  const padHandlers = useLoqTrackpad({
    sensitivity,
    naturalScroll,
    multiFingerGestures: multiFinger,
    send,
    onStatus: setGestureLabel,
  });

  const handleZoneDown = (button: MouseButtonName) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    triggerHaptic(10);
    if (button === "left") setLeftHeld(true);
    else setRightHeld(true);
    send({ type: "down", button });
    setGestureLabel(button === "left" ? "Left click hold" : "Right click hold");
  };

  const handleZoneUp = (button: MouseButtonName) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (button === "left") setLeftHeld(false);
    else setRightHeld(false);
    send({ type: "up", button });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LOQ precision trackpad and hotkeys"
      className={`safe-area-pad fixed inset-0 z-50 flex flex-col justify-between gap-2.5 p-3 sm:p-5 ${
        streamActive ? "bg-(--bg-canvas)/40 backdrop-blur-[1px]" : "bg-(--bg-canvas)/92 backdrop-blur-sm"
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-(--border-subtle) bg-(--bg-surface)/90 px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-(length:--text-sm) font-semibold text-(--text-primary)">
            LOQ Trackpad
          </h2>
          <span className="hidden rounded-full border border-(--border-subtle) bg-(--bg-well) px-2 py-0.5 font-mono text-[10px] text-(--text-secondary) sm:inline">
            {gestureLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 font-mono text-[10px] text-(--text-secondary)">
            <span>{sensitivity.toFixed(1)}×</span>
            <input
              type="range"
              min={0.8}
              max={3.0}
              step={0.1}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              aria-label="Trackpad sensitivity"
              className="w-16 accent-(--accent-primary)"
            />
          </label>
          <button
            type="button"
            onClick={() => setNaturalScroll((v) => !v)}
            className="rounded-full border border-(--border-subtle) bg-(--bg-well) px-2 py-0.5 font-mono text-[10px] text-(--text-secondary)"
          >
            {naturalScroll ? "Natural" : "Classic"}
          </button>
          <button
            type="button"
            onClick={() => setMultiFinger((v) => !v)}
            title="Enable 3/4-finger swipes (disable if Android screenshot gesture conflicts)"
            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
              multiFinger
                ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                : "border-(--border-subtle) bg-(--bg-well) text-(--text-secondary)"
            }`}
          >
            3F/4F {multiFinger ? "On" : "Off"}
          </button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close trackpad">
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          className={`hw-card relative flex aspect-[16/10] max-h-full w-full max-w-[min(94vw,560px)] flex-col overflow-hidden rounded-[18px] border border-(--border-strong) ${
            streamActive ? "bg-(--bg-well)/45" : "bg-(--bg-well)/95"
          }`}
        >
          <div
            {...padHandlers}
            className="pad-surface flex flex-1 touch-none flex-col items-center justify-center gap-1 select-none"
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-(--text-muted)">
              {streamActive ? gestureLabel : "Precision Touch Surface"}
            </span>
            <span className="px-3 text-center text-[10px] text-(--text-muted)/80">
              1F Move/Tap · 2×Tap Drag · 2F Scroll / Pinch / Right
            </span>
          </div>

          <div className="grid h-[24%] min-h-11 grid-cols-2 border-t border-(--border-subtle)">
            <button
              type="button"
              aria-label="Left click pad half"
              onPointerDown={handleZoneDown("left")}
              onPointerUp={handleZoneUp("left")}
              onPointerCancel={handleZoneUp("left")}
              className={`border-r border-(--border-subtle) font-mono text-[10px] uppercase tracking-wider transition-colors touch-none ${
                leftHeld
                  ? "bg-(--accent-primary-soft) text-(--accent-primary)"
                  : "bg-(--bg-surface)/55 text-(--text-muted)"
              }`}
            >
              Left Click
            </button>
            <button
              type="button"
              aria-label="Right click pad half"
              onPointerDown={handleZoneDown("right")}
              onPointerUp={handleZoneUp("right")}
              onPointerCancel={handleZoneUp("right")}
              className={`font-mono text-[10px] uppercase tracking-wider transition-colors touch-none ${
                rightHeld
                  ? "bg-(--accent-primary-soft) text-(--accent-primary)"
                  : "bg-(--bg-surface)/55 text-(--text-muted)"
              }`}
            >
              Right Click
            </button>
          </div>
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-center gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => send({ type: "click", button: "middle" })}>
          Middle
        </Button>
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
        <Button variant="ghost" size="sm" onClick={() => send({ type: "hotkey", key: "vol_down" })}>
          Vol-
        </Button>
        <Button variant="ghost" size="sm" onClick={() => send({ type: "hotkey", key: "vol_up" })}>
          <Volume2 className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Mute volume"
          onClick={() => send({ type: "hotkey", key: "vol_mute" })}
        >
          <VolumeX className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
      </footer>
    </div>
  );
}
