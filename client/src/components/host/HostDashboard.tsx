import { useState } from "react";
import { Contrast, Gamepad2, Radio, WifiOff } from "lucide-react";
import { useControllerPrefs } from "@/hooks/useControllerPrefs";
import { useHostState } from "@/hooks/useHostState";
import { ActiveGameBar } from "@/components/host/ActiveGameBar";
import { DriverBanner } from "@/components/host/DriverBanner";
import { KeyboardSplitterCard } from "@/components/host/KeyboardSplitterCard";
import { PairingPanel } from "@/components/host/PairingPanel";
import { ProfileLibrary } from "@/components/host/ProfileLibrary";
import { SlotList } from "@/components/host/SlotList";
import { StreamStatusCard } from "@/components/host/StreamStatusCard";
import { SystemSetupCard } from "@/components/host/SystemSetupCard";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusDot } from "@/components/ui/StatusDot";

interface HostDashboardProps {
  onOpenPad: () => void;
}

export function HostDashboard({ onOpenPad }: HostDashboardProps) {
  const { snapshot, connection } = useHostState();
  const prefs = useControllerPrefs();
  const [actionError, setActionError] = useState<string | null>(null);

  const connectionTone =
    connection.kind === "live" ? "live" : connection.kind === "error" ? "error" : "warn";

  return (
    <main className="min-h-full bg-(--bg-canvas) px-(--space-gutter) py-6">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="hw-card flex h-10 w-10 items-center justify-center rounded-[2px] text-(--accent-primary)">
              <Gamepad2 className="h-5 w-5" strokeWidth={1.5} />
            </div>
            <div>
              <h1 className="text-(length:--text-lg) font-semibold tracking-tight text-(--text-primary)">
                Tether Host
              </h1>
              <p className="text-(length:--text-xs) text-(--text-secondary)">
                Universal LAN virtual controller &amp; auto-profile console
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={prefs.toggleColorScheme}
              aria-label={`Switch to ${prefs.colorScheme === "dark" ? "Light" : "Dark"} mode`}
              className="inline-flex h-7 items-center gap-1.5 rounded-[2px] border border-(--border-subtle) bg-(--bg-elevated) px-2.5 font-mono text-[11px] uppercase tracking-wider text-(--text-secondary) transition-colors hover:text-(--text-primary)"
            >
              <Contrast className="h-3 w-3" strokeWidth={1.5} />
              {prefs.colorScheme === "dark" ? "Dark" : "Light"}
            </button>
            <Badge tone={connection.kind === "live" ? "success" : "warning"}>
              <StatusDot tone={connectionTone} />
              {connection.kind === "live"
                ? "Host Live"
                : connection.kind === "reconnecting"
                  ? `Reconnecting (${connection.attempt})`
                  : connection.kind === "connecting"
                    ? "Connecting"
                    : "Error"}
            </Badge>
            <Badge tone="neutral" className="font-mono">
              <Radio className="h-3 w-3" strokeWidth={1.5} />
              {snapshot?.version ? `v${snapshot.version}` : "v0.3.3"}
            </Badge>
          </div>
        </header>

        {actionError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[2px] border border-(--accent-coral)/30 bg-(--accent-coral-soft) px-4 py-2.5 text-(length:--text-xs) text-(--accent-coral)"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {!snapshot ? (
          <EmptyState
            icon={<WifiOff className="h-7 w-7" strokeWidth={1.5} />}
            title="Waiting for Tether Host Server"
            description="Start Tether.exe to manage slots, pair phones, and map keyboards."
          />
        ) : (
          <>
            <DriverBanner driver={snapshot.driver} />

            <ActiveGameBar
              active={snapshot.activeProfile}
              profiles={snapshot.profiles}
              onError={setActionError}
            />

            <div className="grid gap-5 lg:grid-cols-12">
              <div className="flex flex-col gap-5 lg:col-span-4">
                <PairingPanel
                  pairUrl={snapshot.pairUrl}
                  deepLink={snapshot.deepLink}
                  lanIps={snapshot.lanIps}
                  port={snapshot.port}
                  pinEnabled={snapshot.pinEnabled}
                  onOpenLocalPad={onOpenPad}
                  onError={setActionError}
                />
                <SystemSetupCard onError={setActionError} />
                <StreamStatusCard
                  stream={snapshot.stream}
                  audio={snapshot.audio}
                  onError={setActionError}
                />
              </div>

              <div className="flex flex-col gap-5 lg:col-span-8">
                <SlotList
                  slots={snapshot.slots}
                  profiles={snapshot.profiles}
                  onError={setActionError}
                />
                <KeyboardSplitterCard onError={setActionError} />
                <ProfileLibrary
                  profiles={snapshot.profiles}
                  bindings={snapshot.bindings}
                  suggestedProcess={snapshot.activeProfile.processName}
                  onError={setActionError}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
