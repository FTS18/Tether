import { useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface PinModalProps {
  onSubmit: (pin: string) => void;
}

export function PinModal({ onSubmit }: PinModalProps) {
  const [pin, setPin] = useState("");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Room PIN required"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/85 p-4"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin.trim()) onSubmit(pin.trim());
        }}
        className="hw-card w-full max-w-xs space-y-4 rounded-(--radius-card) p-5"
      >
        <div className="flex items-center gap-2.5">
          <Lock className="h-5 w-5 text-(--accent-primary)" strokeWidth={1.5} />
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Room Locked
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Enter the PIN shown on the Host Dashboard.
            </p>
          </div>
        </div>

        <input
          type="password"
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="PIN"
          aria-label="Room PIN"
          className="w-full rounded-[12px] border border-(--border-strong) bg-(--bg-well) px-3 py-2.5 text-center font-mono text-(length:--text-lg) tracking-widest text-(--text-primary)"
        />

        <Button type="submit" variant="primary" className="w-full">
          Join Slot
        </Button>
      </form>
    </div>
  );
}
