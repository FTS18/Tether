import { X } from "lucide-react";
import { HostPairingContent } from "@/components/controller/HostPairingContent";

interface HostSwitcherModalProps {
  onClose: () => void;
  onPaired?: (apiBase: string) => void;
}

export function HostSwitcherModal({ onClose, onPaired }: HostSwitcherModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Switch host server"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/85 p-3"
    >
      <div className="max-h-[92dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-[2px] border border-(--border-strong) bg-(--bg-surface) p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2 border-b border-(--border-subtle) pb-3">
          <div>
            <h2 className="font-display text-lg uppercase tracking-wide text-(--text-primary)">
              Switch Host PC
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Find PCs on Wi-Fi, scan a Host QR code, or enter a new IP.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close host switcher"
            className="rounded-[2px] p-1 text-(--text-muted) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <HostPairingContent
          onPaired={
            onPaired
              ? (apiBase) => {
                  onClose();
                  onPaired(apiBase);
                }
              : undefined
          }
        />
      </div>
    </div>
  );
}
