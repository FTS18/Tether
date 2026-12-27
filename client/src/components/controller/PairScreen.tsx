import { useEffect } from "react";
import { HostPairingContent } from "@/components/controller/HostPairingContent";
import { setAppOrientation } from "@/lib/orientation";

interface PairScreenProps {
  onPaired: (apiBase: string) => void;
}

export function PairScreen({ onPaired }: PairScreenProps) {
  useEffect(() => {
    setAppOrientation("portrait");
  }, []);

  return (
    <main className="safe-area-pad flex min-h-dvh flex-col bg-(--bg-canvas) px-4 py-6 sm:justify-center sm:p-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 sm:max-w-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-(--border-subtle) pb-4">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] bg-(--text-primary) font-(family-name:--font-display) text-lg leading-none text-(--bg-well)"
            >
              T
            </span>
            <div>
              <h1 className="font-display text-xl uppercase leading-none tracking-wide text-(--text-primary)">
                Tether
              </h1>
              <p className="mt-1 text-(length:--text-xs) text-(--text-muted)">
                Connect to your PC on Wi-Fi
              </p>
            </div>
          </div>
          <span className="rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-(--text-secondary)">
            No Root CA
          </span>
        </header>

        <section className="rounded-[2px] border border-(--border-strong) bg-(--bg-surface) p-4 sm:p-5">
          <HostPairingContent autoDiscover onPaired={onPaired} />
        </section>

        <p className="text-center font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
          Switches to landscape automatically when connected
        </p>
      </div>
    </main>
  );
}
