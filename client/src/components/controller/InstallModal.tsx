import { Download, X } from "lucide-react";
import type { InstallPlatform } from "@/hooks/useInstallPrompt";
import { Button } from "@/components/ui/Button";

interface InstallModalProps {
  platform: InstallPlatform;
  isSecure: boolean;
  onPromptInstall: () => void;
  onClose: () => void;
}

export function InstallModal({ platform, isSecure, onPromptInstall, onClose }: InstallModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Tether to home screen"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/75 p-4"
    >
      <div className="hw-card w-full max-w-sm space-y-4 rounded-(--radius-card) p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Install Tether
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Open full-screen in landscape like a native gamepad app.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="rounded-full p-1 text-(--text-muted) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {platform === "native" ? (
          <Button variant="primary" className="w-full" onClick={onPromptInstall}>
            <Download className="h-4 w-4" strokeWidth={1.5} />
            Add to Home Screen
          </Button>
        ) : platform === "ios" ? (
          <ol className="space-y-2 text-(length:--text-xs) text-(--text-secondary)">
            <li>1. Tap the Safari <strong className="text-(--text-primary)">Share</strong> button.</li>
            <li>2. Choose <strong className="text-(--text-primary)">Add to Home Screen</strong>.</li>
            <li>3. Launch Tether from your home screen in landscape.</li>
          </ol>
        ) : platform === "android-http" ? (
          <div className="space-y-3 text-(length:--text-xs) text-(--text-secondary)">
            <ol className="space-y-1.5">
              <li>1. Tap the Chrome <strong className="text-(--text-primary)">⋮ Menu</strong> icon.</li>
              <li>2. Tap <strong className="text-(--text-primary)">Add to Home screen</strong>.</li>
              <li>3. Confirm to launch full-screen without the address bar.</li>
            </ol>
            {!isSecure ? (
              <p className="rounded-[10px] border border-(--accent-amber)/25 bg-(--accent-amber-soft) px-3 py-2 text-(--accent-amber)">
                Chrome hides the automatic install popup on plain HTTP LAN addresses. Manual Add to
                Home screen still works, or run over HTTPS for native install prompts.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Open this page on your phone over Wi-Fi to add it to your home screen, or use your
            browser&apos;s Install App option in the address bar.
          </p>
        )}

        <Button variant="ghost" size="sm" className="w-full" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
