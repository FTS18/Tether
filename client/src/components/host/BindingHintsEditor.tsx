import type { ButtonHints } from "@/types/profile";

interface BindingHintsEditorProps {
  hints: ButtonHints;
  tipsText: string;
  onChangeHint: (key: keyof ButtonHints, value: string) => void;
  onChangeTips: (value: string) => void;
}

const HINT_FIELDS: Array<{ key: keyof ButtonHints; label: string }> = [
  { key: "south", label: "A / Cross" },
  { key: "east", label: "B / Circle" },
  { key: "west", label: "X / Square" },
  { key: "north", label: "Y / Triangle" },
  { key: "lb", label: "LB / L1" },
  { key: "rb", label: "RB / R1" },
  { key: "lt", label: "LT / L2" },
  { key: "rt", label: "RT / R2" },
  { key: "leftStick", label: "Left Stick (LS)" },
  { key: "ls", label: "L3 Click" },
  { key: "rightStick", label: "Right Stick (RS)" },
  { key: "rs", label: "R3 Click" },
  { key: "dpad", label: "D-Pad" },
  { key: "back", label: "View / Share" },
  { key: "start", label: "Menu / Options" },
];

export function BindingHintsEditor({
  hints,
  tipsText,
  onChangeHint,
  onChangeTips,
}: BindingHintsEditorProps) {
  return (
    <div className="space-y-3 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) p-3">
      <p className="font-mono text-(length:--text-xs) uppercase tracking-wider text-(--text-muted)">
        Optional Button Labels (leave blank to keep preset default)
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {HINT_FIELDS.map((field) => (
          <label key={field.key} className="flex flex-col gap-1 text-(length:--text-xs)">
            <span className="text-(--text-muted)">{field.label}</span>
            <input
              type="text"
              value={hints[field.key]}
              maxLength={32}
              onChange={(e) => onChangeHint(field.key, e.target.value)}
              placeholder="Default"
              className="rounded-[8px] border border-(--border-strong) bg-(--bg-surface) px-2.5 py-1.5 text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted)"
            />
          </label>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-(length:--text-xs)">
        <span className="text-(--text-muted)">Combo Tips (one per line)</span>
        <textarea
          rows={3}
          value={tipsText}
          onChange={(e) => onChangeTips(e.target.value)}
          placeholder="RT + A: Finisher&#10;RS Down: Pin Opponent"
          className="rounded-[8px] border border-(--border-strong) bg-(--bg-surface) px-2.5 py-1.5 text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted)"
        />
      </label>
    </div>
  );
}
