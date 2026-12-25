import { useState } from "react";
import { Check, Layers, ScanLine, X } from "lucide-react";
import type { ScanControlsResponse } from "@/lib/hostApi";
import { approvePendingMacros, scanControlsScreen } from "@/lib/hostApi";
import type { MacroCombo } from "@/types/profile";
import { Button } from "@/components/ui/Button";

interface ScanControlsModalProps {
  processName: string;
  pendingMacros: MacroCombo[];
  onClose: () => void;
}

export function ScanControlsModal({
  processName,
  pendingMacros,
  onClose,
}: ScanControlsModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanControlsResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const activePending = result?.pendingMacros ?? pendingMacros;

  const runScan = async (merge: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await scanControlsScreen(merge, processName || undefined);
      setResult(res);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Screen scan failed.");
    } finally {
      setBusy(false);
    }
  };

  const toggleMacro = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleApprove = async () => {
    if (!processName || selectedIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await approvePendingMacros(processName, selectedIds);
      setSelectedIds([]);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              pendingMacros: (prev.pendingMacros ?? []).filter(
                (m) => !selectedIds.includes(m.id),
              ),
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve macros.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan game controls screen"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/80 p-3 backdrop-blur-[2px] sm:p-5"
    >
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="hw-card flex max-h-[88dvh] w-full max-w-lg flex-col gap-3.5 overflow-y-auto rounded-(--radius-card) p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Scan Controls Screen
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Open Settings → Controls on your PC ({processName || "active window"}), then tap Scan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scan dialog"
            className="rounded-full p-1 text-(--text-muted) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => void runScan(false)}
          >
            <ScanLine className="h-3.5 w-3.5" strokeWidth={1.5} />
            {busy ? "Scanning..." : "Scan Page"}
          </Button>
          <Button
            variant="surface"
            size="sm"
            disabled={busy}
            onClick={() => void runScan(true)}
          >
            <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
            Merge Next Page
          </Button>
        </div>

        {error ? (
          <p className="rounded-[10px] border border-(--accent-coral)/40 bg-(--accent-coral)/12 px-3 py-2 text-(length:--text-xs) text-(--accent-coral)">
            {error}
          </p>
        ) : null}

        {result ? (
          <div className="space-y-2 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) p-3 text-(length:--text-xs)">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-(--text-primary)">
                {result.scanned
                  ? `Extracted ${result.matchedCount} button label(s)`
                  : "No button labels matched"}
              </span>
              <span className="font-mono text-[10px] uppercase text-(--text-muted)">
                {result.provider}
              </span>
            </div>
            {result.message ? (
              <p className="text-(--text-secondary)">{result.message}</p>
            ) : null}
            {result.hints ? (
              <div className="grid grid-cols-2 gap-1 pt-1">
                {Object.entries(result.hints)
                  .filter(([, val]) => Boolean(val))
                  .map(([key, val]) => (
                    <div key={key} className="flex justify-between gap-2 truncate">
                      <span className="font-mono uppercase text-(--text-muted)">{key}</span>
                      <span className="truncate text-(--text-primary)">{val}</span>
                    </div>
                  ))}
              </div>
            ) : null}
            {!result.scanned && result.sampleLines && result.sampleLines.length > 0 ? (
              <p className="pt-1 font-mono text-[10px] text-(--text-muted)">
                Read: {result.sampleLines.slice(0, 5).join(" · ")}
              </p>
            ) : null}
          </div>
        ) : null}

        {activePending.length > 0 ? (
          <div className="space-y-2 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) p-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
              Review Detected Macros (disabled until approved)
            </p>
            <div className="space-y-1.5">
              {activePending.map((macro) => {
                const checked = selectedIds.includes(macro.id);
                return (
                  <label
                    key={macro.id}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-(--border-subtle) bg-(--bg-surface) px-2.5 py-1.5 text-(length:--text-xs)"
                  >
                    <span className="flex items-center gap-2 text-(--text-primary)">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMacro(macro.id)}
                        className="accent-(--accent-primary)"
                      />
                      {macro.label}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-(--text-muted)">
                      {macro.rt > 0 ? "RT+" : ""}
                      {macro.lt > 0 ? "LT+" : ""}
                      {macro.buttons.join("+")}
                    </span>
                  </label>
                );
              })}
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || selectedIds.length === 0}
              onClick={() => void handleApprove()}
              className="w-full"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
              Approve Selected ({selectedIds.length})
            </Button>
          </div>
        ) : null}

        <Button variant="surface" size="sm" onClick={onClose} className="w-full">
          Done
        </Button>
      </div>
    </div>
  );
}
