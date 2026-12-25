import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface RelabelTarget {
  key: string;
  buttonLabel: string;
  currentHint: string;
}

interface QuickRelabelModalProps {
  target: RelabelTarget;
  processName: string;
  onSave: (key: string, value: string) => Promise<void>;
  onClose: () => void;
}

export function QuickRelabelModal({
  target,
  processName,
  onSave,
  onClose,
}: QuickRelabelModalProps) {
  const maxLen =
    target.key === "dpad" || target.key === "leftStick" || target.key === "rightStick" ? 40 : 32;
  const [value, setValue] = useState(target.currentHint);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(target.key, value.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save button label.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Rename ${target.buttonLabel} action`}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/80 p-4 backdrop-blur-[2px]"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onPointerDown={(e) => e.stopPropagation()}
        className="hw-card flex w-full max-w-sm flex-col gap-3 rounded-(--radius-card) p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Relabel {target.buttonLabel}
            </h2>
            <p className="text-(length:--text-xs) text-(--text-muted)">
              Saved for {processName || "active game"} across all phones.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close relabel dialog"
            className="rounded-full p-1 text-(--text-muted) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
            Action label
          </span>
          <input
            type="text"
            autoFocus
            maxLength={maxLen}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. Heavy Strike, Reload, Reverse"
            className="w-full rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 text-(length:--text-sm) text-(--text-primary) outline-none focus:border-(--accent-primary)"
          />
        </label>

        {error ? (
          <p className="text-(length:--text-xs) text-(--accent-coral)">{error}</p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="surface" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </form>
    </div>
  );
}
