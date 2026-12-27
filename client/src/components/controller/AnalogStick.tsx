import { useRef, useState } from "react";
import type { StickState } from "@/types/controller";
import type { DirectionalHints } from "@/lib/directionalHints";
import { formatPrefixedCaption, formatStickClickTag } from "@/lib/directionalHints";
import { triggerHaptic } from "@/lib/haptics";

interface AnalogStickProps {
  label: string;
  stickCode?: string;
  hint?: string;
  sizeClass?: string;
  deadzone?: number;
  curve?: number;
  floating?: boolean;
  onChange: (state: StickState) => void;
  clickLabel?: string;
  clickHint?: string;
  clickSide?: "left" | "right";
  directionalHints?: DirectionalHints | null;
  reserveRingLabels?: boolean;
  relabelMode?: boolean;
  onRelabel?: (key: string, buttonLabel: string, currentHint: string) => void;
  onClickPress?: (pressed: boolean) => void;
}

const DOUBLE_TAP_MS = 280;
const MAX_FLOAT_OFFSET_PX = 24;

export function AnalogStick({
  label,
  stickCode,
  hint,
  sizeClass = "h-28 w-28 sm:h-30 sm:w-30",
  deadzone = 0.08,
  curve = 1.35,
  floating = false,
  onChange,
  clickLabel,
  clickHint,
  clickSide = "left",
  directionalHints,
  reserveRingLabels = false,
  relabelMode = false,
  onRelabel,
  onClickPress,
}: AnalogStickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const originRef = useRef<{ cx: number; cy: number; maxRadius: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const [knob, setKnob] = useState<StickState>({ x: 0, y: 0 });
  const [floatShift, setFloatShift] = useState<StickState>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const origin = originRef.current;
    if (!origin) return;
    const { cx, cy, maxRadius } = origin;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const distance = Math.hypot(dx, dy);
    const clampedDist = Math.min(distance, maxRadius);
    const ratio = distance > 0 ? clampedDist / distance : 0;

    const normX = (dx * ratio) / maxRadius;
    const normY = -(dy * ratio) / maxRadius;
    const mag = Math.hypot(normX, normY);

    setKnob({ x: dx * ratio, y: dy * ratio });
    if (mag < deadzone) {
      onChange({ x: 0, y: 0 });
      return;
    }
    const linear = Math.min(1, (mag - deadzone) / (1 - deadzone));
    // Exponent > 1 smooths micro-aim near center while preserving full turn speed at rim.
    const curved = Math.pow(linear, Math.max(1, curve));
    onChange({
      x: (normX / mag) * curved,
      y: (normY / mag) * curved,
    });
  };

  const reset = () => {
    pointerIdRef.current = null;
    originRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    setFloatShift({ x: 0, y: 0 });
    onChange({ x: 0, y: 0 });
  };

  const clickTag = clickLabel ? formatStickClickTag(clickLabel, clickHint) : "";
  const desktopCaption = directionalHints
    ? formatPrefixedCaption(
        stickCode,
        directionalHints.baseCaption,
        stickCode === "RS" ? "Right Stick" : label,
      )
    : formatPrefixedCaption(stickCode, hint, label);
  const mobileCaption = directionalHints?.sideSummary
    ? formatPrefixedCaption(stickCode, directionalHints.sideSummary, desktopCaption)
    : desktopCaption;

  return (
    <div className="flex flex-col items-center gap-1">
      {clickLabel && onClickPress ? (
        <div
          className={`flex w-full ${
            clickSide === "left" ? "justify-start" : "justify-end"
          }`}
        >
          <button
            type="button"
            aria-label={`${clickTag} (or double-tap stick)`}
            onContextMenu={(e) => {
              if (!onRelabel) return;
              e.preventDefault();
              onRelabel(clickSide === "left" ? "ls" : "rs", clickLabel, clickHint ?? "");
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (relabelMode && onRelabel) {
                onRelabel(clickSide === "left" ? "ls" : "rs", clickLabel, clickHint ?? "");
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              triggerHaptic(10);
              onClickPress(true);
            }}
            onPointerUp={() => {
              if (!relabelMode) onClickPress(false);
            }}
            onPointerCancel={() => {
              if (!relabelMode) onClickPress(false);
            }}
            className={`hw-cap pad-surface flex h-6.5 items-center justify-center whitespace-nowrap rounded-full px-2 font-mono text-[10px] font-semibold tracking-tight text-(--text-primary) ${
              relabelMode ? "border-dashed border-(--accent-primary)/70" : ""
            }`}
          >
            {clickTag}
          </button>
        </div>
      ) : null}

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
          ref={baseRef}
          role="application"
          aria-label={hint ? `${stickCode ?? label} stick — ${hint}` : `${stickCode ?? label} stick`}
          style={{ transform: `translate(${floatShift.x}px, ${floatShift.y}px)` }}
          onPointerDown={(e) => {
            if (pointerIdRef.current !== null) return;
            pointerIdRef.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            setActive(true);
            triggerHaptic(6);

            const rect = e.currentTarget.getBoundingClientRect();
            const baseCx = rect.left + rect.width / 2;
            const baseCy = rect.top + rect.height / 2;
            const maxRadius = rect.width * 0.36;

            let shiftX = 0;
            let shiftY = 0;
            if (floating) {
              shiftX = Math.max(-MAX_FLOAT_OFFSET_PX, Math.min(MAX_FLOAT_OFFSET_PX, e.clientX - baseCx));
              shiftY = Math.max(-MAX_FLOAT_OFFSET_PX, Math.min(MAX_FLOAT_OFFSET_PX, e.clientY - baseCy));
              setFloatShift({ x: shiftX, y: shiftY });
            }
            originRef.current = { cx: baseCx + shiftX, cy: baseCy + shiftY, maxRadius };

            // Double-tap on stick triggers L3/R3 without moving thumbs off the stick.
            const now = performance.now();
            if (onClickPress && now - lastTapRef.current < DOUBLE_TAP_MS) {
              triggerHaptic(12);
              onClickPress(true);
              window.setTimeout(() => onClickPress(false), 110);
              lastTapRef.current = 0;
            } else {
              lastTapRef.current = now;
            }
            updateFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (pointerIdRef.current !== e.pointerId) return;
            updateFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (pointerIdRef.current === e.pointerId) {
              e.currentTarget.releasePointerCapture(e.pointerId);
              reset();
            }
          }}
          onPointerCancel={reset}
          className={`pad-surface relative flex shrink-0 items-center justify-center rounded-full border border-(--border-strong) bg-(--bg-well) transition-transform duration-75 ${sizeClass}`}
        >
          <div
            aria-hidden="true"
            className="h-[68%] w-[68%] rounded-full border border-dashed border-(--border-subtle)"
          />
          <div
            aria-hidden="true"
            style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
            className={`hw-cap absolute flex h-[48%] w-[48%] items-center justify-center rounded-full ${
              active ? "border-(--border-active)" : ""
            }`}
          >
            {stickCode ? (
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-(--border-strong) bg-(--bg-well) font-mono text-[9px] font-semibold tracking-wider text-(--text-secondary)">
                {stickCode}
              </span>
            ) : (
              <span className="h-3 w-3 rounded-full border border-(--border-strong) bg-(--bg-well)" />
            )}
          </div>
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

      <button
        type="button"
        onClick={() => {
          if (relabelMode && onRelabel) {
            onRelabel(
              clickSide === "left" ? "leftStick" : "rightStick",
              stickCode ?? label,
              hint ?? "",
            );
          }
        }}
        onContextMenu={(e) => {
          if (!onRelabel) return;
          e.preventDefault();
          onRelabel(
            clickSide === "left" ? "leftStick" : "rightStick",
            stickCode ?? label,
            hint ?? "",
          );
        }}
        className={`rounded-md px-1 font-mono text-[10px] uppercase leading-tight tracking-wide text-(--text-secondary) ${
          relabelMode ? "border border-dashed border-(--accent-primary)/70 cursor-pointer" : "cursor-default"
        }`}
      >
        <span className="max-w-36 wrap-break-word text-center md:hidden">{mobileCaption}</span>
        <span className="hidden max-w-40 wrap-break-word text-center md:inline">
          {desktopCaption}
        </span>
      </button>
    </div>
  );
}
