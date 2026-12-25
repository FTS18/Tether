import { useState } from "react";
import type { ButtonName } from "@/types/controller";
import type { ButtonHints, ButtonLabels } from "@/types/profile";
import { triggerHaptic } from "@/lib/haptics";

interface TriggerClusterProps {
  side: "left" | "right";
  labels: ButtonLabels;
  hints: ButtonHints;
  showHints: boolean;
  analog: boolean;
  racing: boolean;
  livePrompts?: Record<string, string>;
  relabelMode?: boolean;
  onRelabel?: (key: string, buttonLabel: string, currentHint: string) => void;
  onButton: (button: ButtonName, pressed: boolean) => void;
  onTrigger: (side: "lt" | "rt", value: number) => void;
}

export function TriggerCluster({
  side,
  labels,
  hints,
  showHints,
  analog,
  racing,
  livePrompts,
  relabelMode = false,
  onRelabel,
  onButton,
  onTrigger,
}: TriggerClusterProps) {
  const triggerKey: "lt" | "rt" = side === "left" ? "lt" : "rt";
  const bumperKey: ButtonName = side === "left" ? "lb" : "rb";
  const [triggerValue, setTriggerValue] = useState(0);
  const [bumperPressed, setBumperPressed] = useState(false);

  const handleAnalogPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / rect.height;
    const value = Math.max(0, Math.min(1, 1 - ratio * 0.25));
    const next = ratio >= 0 && ratio <= 1 ? value : 1;
    setTriggerValue(next);
    onTrigger(triggerKey, next);
  };

  const liveTrigger = livePrompts?.[triggerKey];
  const liveBumper = livePrompts?.[bumperKey];
  const triggerHint = liveTrigger || (showHints ? hints[triggerKey] : "");
  const bumperHint = liveBumper || (showHints ? hints[bumperKey] : "");

  return (
    <div className="flex w-full min-w-0 flex-col gap-1 sm:w-32 lg:w-44 lg:gap-1.5">
      <div
        role="button"
        tabIndex={0}
        aria-label={
          triggerHint
            ? `${labels[triggerKey]} — ${triggerHint}`
            : labels[triggerKey]
        }
        data-pressed={triggerValue > 0}
        onContextMenu={(e) => {
          if (!onRelabel) return;
          e.preventDefault();
          onRelabel(triggerKey, labels[triggerKey], hints[triggerKey]);
        }}
        onPointerDown={(e) => {
          if (relabelMode && onRelabel) {
            e.preventDefault();
            onRelabel(triggerKey, labels[triggerKey], hints[triggerKey]);
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          triggerHaptic(8);
          if (analog && racing) {
            handleAnalogPointer(e);
          } else {
            setTriggerValue(1);
            onTrigger(triggerKey, 1);
          }
        }}
        onPointerMove={(e) => {
          if (!relabelMode && triggerValue > 0 && analog && racing) {
            handleAnalogPointer(e);
          }
        }}
        onPointerUp={() => {
          if (relabelMode) return;
          setTriggerValue(0);
          onTrigger(triggerKey, 0);
        }}
        onPointerCancel={() => {
          if (relabelMode) return;
          setTriggerValue(0);
          onTrigger(triggerKey, 0);
        }}
        className={`hw-cap pad-surface relative flex flex-col items-center justify-center overflow-hidden rounded-[12px] px-2 font-mono text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--text-primary) ${
          racing ? "h-14 sm:h-16 lg:h-24" : "h-9.5 sm:h-10 lg:h-12"
        } ${
          liveTrigger
            ? "border-(--accent-primary) bg-(--accent-primary-soft)"
            : relabelMode
              ? "border-dashed border-(--accent-primary)/70"
              : ""
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-(--border-strong)"
        />
        <span
          aria-hidden="true"
          style={{ width: `${Math.round(triggerValue * 100)}%` }}
          className="pointer-events-none absolute left-0 top-0 h-[2px] bg-(--accent-primary) transition-[width] duration-75"
        />
        <span
          aria-hidden="true"
          style={{ height: `${Math.round(triggerValue * 100)}%` }}
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-(--accent-primary)/28 transition-[height] duration-75"
        />
        <span className="relative z-10 text-[13px] font-bold tracking-[0.06em]">{labels[triggerKey]}</span>
        {triggerHint ? (
          <span className="relative z-10 max-w-full truncate font-sans text-[10px] font-normal normal-case tracking-normal text-(--text-muted)">
            {triggerHint}
          </span>
        ) : null}
      </div>

      <button
        type="button"
        data-pressed={bumperPressed}
        aria-label={
          bumperHint
            ? `${labels[bumperKey]} — ${bumperHint}`
            : labels[bumperKey]
        }
        onContextMenu={(e) => {
          if (!onRelabel) return;
          e.preventDefault();
          onRelabel(bumperKey, labels[bumperKey], hints[bumperKey]);
        }}
        onPointerDown={(e) => {
          if (relabelMode && onRelabel) {
            e.preventDefault();
            onRelabel(bumperKey, labels[bumperKey], hints[bumperKey]);
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          setBumperPressed(true);
          triggerHaptic(8);
          onButton(bumperKey, true);
        }}
        onPointerUp={() => {
          if (relabelMode) return;
          setBumperPressed(false);
          onButton(bumperKey, false);
        }}
        onPointerCancel={() => {
          if (relabelMode) return;
          setBumperPressed(false);
          onButton(bumperKey, false);
        }}
        className={`hw-cap pad-surface flex h-7.5 flex-col items-center justify-center rounded-[10px] px-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-(--text-primary) sm:h-8 lg:h-10 lg:px-2 lg:text-[11px] ${
          liveBumper
            ? "border-(--accent-primary) bg-(--accent-primary-soft)"
            : relabelMode
              ? "border-dashed border-(--accent-primary)/70"
              : ""
        }`}
      >
        <span>{labels[bumperKey]}</span>
        {bumperHint ? (
          <span className="max-w-full truncate font-sans text-[10px] font-normal normal-case tracking-normal text-(--text-secondary)">
            {bumperHint}
          </span>
        ) : null}
      </button>
    </div>
  );
}
