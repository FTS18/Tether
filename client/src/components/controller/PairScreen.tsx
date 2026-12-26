import { HostPairingContent } from "@/components/controller/HostPairingContent";

interface PairScreenProps {
  onPaired: (apiBase: string) => void;
}

export function PairScreen({ onPaired }: PairScreenProps) {
  return (
    <main className="safe-area-pad flex min-h-dvh flex-col justify-center bg-(--bg-canvas) p-4">
      <div className="mx-auto w-full max-w-3xl space-y-4 rounded-[2px] border border-(--border-strong) bg-(--bg-surface) p-4 sm:p-5">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border-subtle) pb-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-[2px] bg-(--text-primary) font-(family-name:--font-display) text-base leading-none text-(--bg-well)"
            >
              T
            </span>
            <div>
              <h1 className="font-display text-lg uppercase leading-none tracking-wide text-(--text-primary)">
                Pair Tether Host
              </h1>
              <p className="mt-0.5 text-[11px] text-(--text-muted)">
                Same Wi-Fi or mobile hotspot · No Root CA needed
              </p>
            </div>
          </div>
          <span className="rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-(--text-secondary)">
            Offline Ready
          </span>
        </header>

        <HostPairingContent autoDiscover onPaired={onPaired} />
      </div>
    </main>
  );
}
