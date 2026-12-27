import { useRef, useState } from "react";
import type { ButtonName, ControllerType } from "@/types/controller";
import type { ButtonHints, ButtonLabels, ProfileFeatures } from "@/types/profile";
import { triggerHaptic } from "@/lib/haptics";
import { PromptGlyph } from "@/components/controller/PromptGlyphPack";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";

type FaceBtn = "south" | "east" | "west" | "north";

interface ActionClusterProps {
  controllerType: ControllerType;
  promptTheme: PromptTheme;
  labels: ButtonLabels;
  hints: ButtonHints;
  showHints: boolean;
  features: ProfileFeatures;
  enlarged: boolean;
  slidePress?: boolean;
  livePrompts?: Record<string, string>;
  relabelMode?: boolean;
  onRelabel?: (key: string, buttonLabel: string, currentHint: string) => void;
  onButton: (button: ButtonName, pressed: boolean) => void;
}

const XBOX_ACCENTS: Record<FaceBtn, string> = {
  south: "border-(--pad-a)/65 text-(--pad-a)",
  east: "border-(--pad-b)/65 text-(--pad-b)",
  west: "border-(--pad-x)/65 text-(--pad-x)",
  north: "border-(--pad-y)/65 text-(--pad-y)",
};

const DS4_ACCENTS: Record<FaceBtn, string> = {
  south: "border-(--pad-x)/65 text-(--pad-x)",
  east: "border-(--pad-b)/65 text-(--pad-b)",
  west: "border-(--accent-rose)/65 text-(--accent-rose)",
  north: "border-(--pad-a)/65 text-(--pad-a)",
};

const POSITION_CLASSES: Record<FaceBtn, string> = {
  north: "top-0 left-1/2 -translate-x-1/2",
  south: "bottom-0 left-1/2 -translate-x-1/2",
  west: "left-0 top-1/2 -translate-y-1/2",
  east: "right-0 top-1/2 -translate-y-1/2",
};

const COMPACT_HINTS: Record<string, string> = {
  "Alt Action": "Action",
  "Heavy Attack": "Heavy",
  "Heavy Strike": "Heavy",
  "Light Attack": "Light",
  "Light Strike": "Light",
  "Grab / Irish Whip": "Grab",
  "Reverse / Block": "Reverse",
  Handbrake: "Brake",
  "Rewind / Cam": "Rewind",
  "Nitro / Look": "Nitro",
  "Reset / Clutch": "Reset",
};

function formatHint(value: string): string {
  const mapped = COMPACT_HINTS[value.trim()];
  if (mapped) return mapped;
  const first = value.split("/")[0]?.trim() ?? "";
  return COMPACT_HINTS[first] ?? first;
}

export function ActionCluster({
  controllerType,
  promptTheme,
  labels,
  hints,
  showHints,
  enlarged,
  slidePress = true,
  livePrompts,
  relabelMode = false,
  onRelabel,
  onButton,
}: ActionClusterProps) {
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const clusterRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<Map<number, FaceBtn>>(new Map());
  const accents = controllerType === "ds4" ? DS4_ACCENTS : XBOX_ACCENTS;
  const clusterSize = enlarged
    ? "h-36 w-36 sm:h-42 sm:w-42 lg:h-56 lg:w-56"
    : "h-34 w-34 sm:h-40 sm:w-40 lg:h-52 lg:w-52";
  const btnSize = enlarged
    ? "h-13 w-13 sm:h-14.5 sm:w-14.5 lg:h-19 lg:w-19 text-(length:--text-sm) lg:text-(length:--text-base)"
    : "h-12 w-12 sm:h-13.5 sm:w-13.5 lg:h-18 lg:w-18 text-(length:--text-xs) lg:text-(length:--text-sm)";

  const buttons: FaceBtn[] = ["north", "west", "east", "south"];

  const setBtnState = (pos: FaceBtn, down: boolean) => {
    setPressed((prev) => (Boolean(prev[pos]) === down ? prev : { ...prev, [pos]: down }));
    onButton(pos, down);
  };

  const releasePointer = (pointerId: number) => {
    const prev = activePointerRef.current.get(pointerId);
    if (!prev) return;
    activePointerRef.current.delete(pointerId);
    setBtnState(prev, false);
  };

  return (
    <div
      ref={clusterRef}
      className={`pad-surface relative shrink-0 ${clusterSize}`}
      role="group"
      aria-label="Action Buttons"
      onPointerMove={(e) => {
        if (!slidePress || relabelMode) return;
        const current = activePointerRef.current.get(e.pointerId);
        if (!current) return;
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-face-btn]");
        const next = hit?.getAttribute("data-face-btn") as FaceBtn | null;
        if (!next || next === current) return;
        activePointerRef.current.set(e.pointerId, next);
        setBtnState(current, false);
        triggerHaptic(6);
        setBtnState(next, true);
      }}
      onPointerUp={(e) => {
        if (!relabelMode) releasePointer(e.pointerId);
      }}
      onPointerCancel={(e) => {
        if (!relabelMode) releasePointer(e.pointerId);
      }}
    >
      {buttons.map((pos) => {
        const liveLabel = livePrompts?.[pos];
        const rawHint = liveLabel || hints[pos];
        const sub = liveLabel || (showHints && hints[pos] ? formatHint(hints[pos]) : "");
        return (
          <button
            key={pos}
            type="button"
            data-face-btn={pos}
            data-pressed={Boolean(pressed[pos])}
            aria-label={sub ? `${labels[pos]} — ${rawHint}` : labels[pos]}
            aria-pressed={Boolean(pressed[pos])}
            onContextMenu={(e) => {
              if (!onRelabel) return;
              e.preventDefault();
              onRelabel(pos, labels[pos], hints[pos]);
            }}
            onPointerDown={(e) => {
              if (relabelMode && onRelabel) {
                e.preventDefault();
                onRelabel(pos, labels[pos], hints[pos]);
                return;
              }
              activePointerRef.current.set(e.pointerId, pos);
              clusterRef.current?.setPointerCapture(e.pointerId);
              triggerHaptic(10);
              setBtnState(pos, true);
            }}
            className={`hw-cap pad-surface absolute flex flex-col items-center justify-center rounded-full px-1 font-semibold leading-none ${btnSize} ${POSITION_CLASSES[pos]} ${
              liveLabel
                ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--text-primary) motion-safe:animate-pulse"
                : relabelMode
                  ? "border-dashed border-(--accent-primary)/70 " + accents[pos]
                  : accents[pos]
            }`}
          >
            <PromptGlyph
              action={pos}
              controllerType={controllerType}
              theme={promptTheme}
              label={labels[pos]}
            />
            {sub ? (
              <span className="mt-0.5 max-w-full whitespace-nowrap font-sans text-[10px] font-semibold leading-none tracking-tight text-(--text-primary)">
                {sub}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
