import { useRef, useState } from "react";
import type { ButtonName } from "@/types/controller";
import type { DirectionalHints } from "@/lib/directionalHints";
import { formatPrefixedCaption } from "@/lib/directionalHints";
import { triggerHaptic } from "@/lib/haptics";

interface DPadProps {
  onChange: (directions: ButtonName[]) => void;
  hint?: string;
  sizeClass?: string;
  directionalHints?: DirectionalHints | null;
  reserveRingLabels?: boolean;
  relabelMode?: boolean;
  onRelabel?: (key: string, buttonLabel: string, currentHint: string) => void;
}

function resolveDirections(dx: number, dy: number, deadRadius: number): ButtonName[] {
  if (Math.hypot(dx, dy) < deadRadius) return [];
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const dirs: ButtonName[] = [];
  if (angle >= -157.5 && angle <= -22.5) dirs.push("dpad_up");
  if (angle >= 22.5 && angle <= 157.5) dirs.push("dpad_down");
  if (angle >= 112.5 || angle <= -112.5) dirs.push("dpad_left");
  if (angle >= -67.5 && angle <= 67.5) dirs.push("dpad_right");
  return dirs;
}

export function DPad({
  onChange,
  hint,
  sizeClass = "h-28 w-28 sm:h-32 sm:w-32",
  directionalHints,
  reserveRingLabels = false,
  relabelMode = false,
  onRelabel,
}: DPadProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastKeyRef = useRef<string>("");
  const [activeDirs, setActiveDirs] = useState<ButtonName[]>([]);

  const emitFromPoint = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const dirs = resolveDirections(dx, dy, rect.width * 0.14);
    const key = dirs.join(",");
    if (key !== lastKeyRef.current) {
      lastKeyRef.current = key;
      if (dirs.length > 0) triggerHaptic(6);
      setActiveDirs(dirs);
      onChange(dirs);
    }
  };

  const reset = () => {
    pointerIdRef.current = null;
    lastKeyRef.current = "";
    setActiveDirs([]);
    onChange([]);
  };

  const isPressed = (dir: ButtonName) => activeDirs.includes(dir);

  const desktopCaption = directionalHints
    ? formatPrefixedCaption("D-Pad", directionalHints.baseCaption, "D-Pad")
    : hint
      ? formatPrefixedCaption("D-Pad", hint, "D-Pad")
      : "";
  const mobileCaption = directionalHints?.sideSummary
    ? formatPrefixedCaption("D-Pad", directionalHints.sideSummary, desktopCaption)
    : desktopCaption;

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`relative flex items-center justify-center gap-1.5 ${
          reserveRingLabels || directionalHints ? "py-3.5" : ""
        }`}
      >
        {directionalHints?.up ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[9px] font-medium uppercase leading-none tracking-wide text-(--text-secondary)"
          >
            ↑ {directionalHints.up}
          </span>
        ) : null}

        {directionalHints?.left ? (
          <span
            aria-hidden="true"
            className="pointer-events-none hidden whitespace-nowrap font-mono text-[9px] font-medium uppercase leading-none tracking-wide text-(--text-secondary) md:inline"
          >
            ← {directionalHints.left}
          </span>
        ) : null}

        <div
          ref={ref}
          role="application"
          aria-label={hint ? `Directional Pad — ${hint}` : "Directional Pad"}
          onPointerDown={(e) => {
            if (pointerIdRef.current !== null) return;
            pointerIdRef.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            emitFromPoint(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (pointerIdRef.current !== e.pointerId) return;
            emitFromPoint(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (pointerIdRef.current === e.pointerId) {
              e.currentTarget.releasePointerCapture(e.pointerId);
              reset();
            }
          }}
          onPointerCancel={reset}
          className={`pad-surface relative flex shrink-0 items-center justify-center rounded-full border border-(--border-subtle) bg-(--bg-well) ${sizeClass}`}
        >
          <div
            aria-hidden="true"
            data-pressed={isPressed("dpad_up")}
            className="hw-cap absolute top-2 left-1/2 h-[32%] w-[30%] -translate-x-1/2 rounded-t-[10px]"
          />
          <div
            aria-hidden="true"
            data-pressed={isPressed("dpad_down")}
            className="hw-cap absolute bottom-2 left-1/2 h-[32%] w-[30%] -translate-x-1/2 rounded-b-[10px]"
          />
          <div
            aria-hidden="true"
            data-pressed={isPressed("dpad_left")}
            className="hw-cap absolute left-2 top-1/2 h-[30%] w-[32%] -translate-y-1/2 rounded-l-[10px]"
          />
          <div
            aria-hidden="true"
            data-pressed={isPressed("dpad_right")}
            className="hw-cap absolute right-2 top-1/2 h-[30%] w-[32%] -translate-y-1/2 rounded-r-[10px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none z-10 h-[28%] w-[28%] rounded-full border border-(--border-subtle) bg-(--bg-surface)"
          />
        </div>

        {directionalHints?.right ? (
          <span
            aria-hidden="true"
            className="pointer-events-none hidden whitespace-nowrap font-mono text-[9px] font-medium uppercase leading-none tracking-wide text-(--text-secondary) md:inline"
          >
            {directionalHints.right} →
          </span>
        ) : null}

        {directionalHints?.down ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[9px] font-medium uppercase leading-none tracking-wide text-(--text-secondary)"
          >
            ↓ {directionalHints.down}
          </span>
        ) : null}
      </div>

      {desktopCaption ? (
        <button
          type="button"
          onClick={() => {
            if (relabelMode && onRelabel) onRelabel("dpad", "D-Pad", hint ?? "");
          }}
          onContextMenu={(e) => {
            if (!onRelabel) return;
            e.preventDefault();
            onRelabel("dpad", "D-Pad", hint ?? "");
          }}
          className={`rounded-md px-1 font-mono text-[10px] uppercase leading-tight tracking-wide text-(--text-secondary) ${
            relabelMode
              ? "border border-dashed border-(--accent-primary)/70 cursor-pointer"
              : "cursor-default"
          }`}
        >
          <span className="max-w-36 wrap-break-word text-center md:hidden">{mobileCaption}</span>
          <span className="hidden max-w-40 wrap-break-word text-center md:inline">
            {desktopCaption}
          </span>
        </button>
      ) : null}
    </div>
  );
}
