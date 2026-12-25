import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { triggerHaptic } from "@/lib/haptics";
import type { TouchPointInput } from "@/types/controller";

interface Ds4TouchpadProps {
  onTouch: (touch: TouchPointInput | null) => void;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function Ds4Touchpad({ onTouch }: Ds4TouchpadProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const [clicked, setClicked] = useState(false);

  const coordsFromEvent = (event: PointerEvent<HTMLDivElement>) => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    };
  };

  const handleDown = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pos = coordsFromEvent(event);
    setDot(pos);
    onTouch({ active: true, x: pos.x, y: pos.y, click: clicked });
  };

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    const pos = coordsFromEvent(event);
    setDot(pos);
    onTouch({ active: true, x: pos.x, y: pos.y, click: clicked });
  };

  const handleUp = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    setDot(null);
    onTouch(null);
  };

  const handleClickBtn = (pressed: boolean) => {
    setClicked(pressed);
    if (pressed) triggerHaptic(10);
    onTouch(
      pressed
        ? { active: Boolean(dot), x: dot?.x ?? 0.5, y: dot?.y ?? 0.5, click: true }
        : dot
          ? { active: true, x: dot.x, y: dot.y, click: false }
          : null,
    );
  };

  return (
    <div className="flex w-full max-w-52 items-center gap-1.5 sm:max-w-60">
      <div
        ref={padRef}
        role="application"
        aria-label="DualShock 4 touchpad"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        className="relative h-9 flex-1 touch-none rounded-[10px] border border-(--border-strong) bg-(--bg-well)/90 shadow-(--shadow-cap-pressed)"
      >
        {dot ? (
          <span
            aria-hidden="true"
            style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }}
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--accent-primary)"
          />
        ) : (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[9px] uppercase tracking-widest text-(--text-muted)">
            Touchpad
          </span>
        )}
      </div>
      <button
        type="button"
        aria-label="DualShock 4 touchpad click"
        onPointerDown={() => handleClickBtn(true)}
        onPointerUp={() => handleClickBtn(false)}
        onPointerCancel={() => handleClickBtn(false)}
        onPointerLeave={() => {
          if (clicked) handleClickBtn(false);
        }}
        className={`hw-cap h-9 shrink-0 rounded-[10px] px-2 font-mono text-[9px] uppercase tracking-wider ${
          clicked ? "border-(--accent-primary) text-(--accent-primary)" : "text-(--text-muted)"
        }`}
      >
        Clk
      </button>
    </div>
  );
}
