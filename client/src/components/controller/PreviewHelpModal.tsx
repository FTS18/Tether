import { useEffect } from "react";
import { X } from "lucide-react";

interface ManualEntry {
  keys: string;
  action: string;
}

interface PreviewHelpModalProps {
  profileName: string;
  entries: ManualEntry[];
  deadzone: number;
  onChangeDeadzone: (value: number) => void;
  onClose: () => void;
}

export function PreviewHelpModal({
  profileName,
  entries,
  deadzone,
  onChangeDeadzone,
  onClose,
}: PreviewHelpModalProps) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Controls manual and stick calibration"
      className="safe-modal-pad fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-(--bg-scrim) backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-[18px] border border-(--border-strong) bg-(--bg-surface) p-5 shadow-(--shadow-hardware)"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            {profileName} — Controls &amp; Tuning
          </h2>
          <button
            type="button"
            aria-label="Close help"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-elevated) text-(--text-secondary) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {entries.map((entry) => (
            <div
              key={`${entry.keys}-${entry.action}`}
              className="flex items-center gap-2 rounded-[8px] border border-(--border-subtle) bg-(--bg-well) px-2.5 py-1.5"
            >
              <span className="shrink-0 font-mono text-[10px] font-semibold uppercase text-(--accent-primary)">
                {entry.keys}
              </span>
              <span className="truncate text-[11px] text-(--text-secondary)">
                {entry.action}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5 border-t border-(--border-subtle) pt-3">
          <div className="flex items-center justify-between font-mono text-[11px] text-(--text-secondary)">
            <span>LS / RS Deadzone</span>
            <span>{Math.round(deadzone * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.02}
            max={0.25}
            step={0.01}
            value={deadzone}
            onChange={(e) => onChangeDeadzone(Number(e.target.value))}
            aria-label="Analog stick deadzone"
            className="w-full accent-(--accent-primary)"
          />
        </div>
      </div>
    </div>
  );
}
