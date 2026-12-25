import type { MacroCombo } from "@/types/profile";
import { triggerHaptic } from "@/lib/haptics";

interface MacroStripProps {
  combos: MacroCombo[];
  onRunCombo: (combo: MacroCombo) => void;
}

export function MacroStrip({ combos, onRunCombo }: MacroStripProps) {
  if (combos.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="Quick combo macros"
      className="flex flex-wrap items-center justify-center gap-1.5"
    >
      {combos.map((combo) => (
        <button
          key={combo.id}
          type="button"
          onPointerDown={() => {
            triggerHaptic(14);
            onRunCombo(combo);
          }}
          className="hw-cap pad-surface rounded-full border-(--border-strong) px-3 py-1 font-mono text-[10px] font-medium uppercase tracking-wide text-(--text-primary)"
        >
          {combo.label}
        </button>
      ))}
    </div>
  );
}
