import { useState } from "react";
import type { ButtonName } from "@/types/controller";
import type { ButtonLabels } from "@/types/profile";
import { triggerHaptic } from "@/lib/haptics";

interface SystemButtonsProps {
  labels: ButtonLabels;
  onButton: (button: ButtonName, pressed: boolean) => void;
}

export function SystemButtons({ labels, onButton }: SystemButtonsProps) {
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const items: Array<{ key: ButtonName; label: string }> = [
    { key: "back", label: labels.back },
    { key: "guide", label: labels.guide },
    { key: "start", label: labels.start },
  ];

  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-(--border-subtle) bg-(--bg-well) p-1">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          data-pressed={Boolean(pressed[item.key])}
          aria-label={item.label}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setPressed((prev) => ({ ...prev, [item.key]: true }));
            triggerHaptic(8);
            onButton(item.key, true);
          }}
          onPointerUp={() => {
            setPressed((prev) => ({ ...prev, [item.key]: false }));
            onButton(item.key, false);
          }}
          onPointerCancel={() => {
            setPressed((prev) => ({ ...prev, [item.key]: false }));
            onButton(item.key, false);
          }}
          className={`pad-surface rounded-full border px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
            pressed[item.key]
              ? "border-(--accent-primary)/70 bg-(--accent-primary-soft) text-(--text-primary)"
              : "border-transparent text-(--text-secondary) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
