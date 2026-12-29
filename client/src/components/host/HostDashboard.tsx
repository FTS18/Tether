import { useCallback, useEffect, useState } from "react";
import { Contrast, Gamepad2, Radio, ShieldAlert, ShieldCheck, WifiOff } from "lucide-react";
import { useControllerPrefs } from "@/hooks/useControllerPrefs";
import { useHostState } from "@/hooks/useHostState";
import { requestJson } from "@/lib/apiClient";
import { ActiveGameBar } from "@/components/host/ActiveGameBar";
import { DriverBanner } from "@/components/host/DriverBanner";
import { KeyboardSplitterCard } from "@/components/host/KeyboardSplitterCard";
import { PairingPanel } from "@/components/host/PairingPanel";
import { ProfileLibrary } from "@/components/host/ProfileLibrary";
import { SlotList } from "@/components/host/SlotList";
import { StreamStatusCard } from "@/components/host/StreamStatusCard";
import {
  SystemSetupCard,
  systemChecksSchema,
} from "@/components/host/SystemSetupCard";
import type { SystemChecks } from "@/components/host/SystemSetupCard";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusDot } from "@/components/ui/StatusDot";

type HostTab = "home" | "keyboard" | "profiles" | "setup";

const TABS: Array<{ id: HostTab; label: string }> = [
  { id: "home", label: "Home" },
  { id: "keyboard", label: "Keyboard" },
  { id: "profiles", label: "Profiles" },
  { id: "setup", label: "Setup" },
];

interface HostDashboardProps {
  onOpenPad: () => void;
}

export function HostDashboard({ onOpenPad }: HostDashboardProps) {
  const { snapshot, connection } = useHostState();
  const prefs = useControllerPrefs();
  const [tab, setTab] = useState<HostTab>("home");
  const [actionError, setActionError] = useState<string | null>(null);
  const [checks, setChecks] = useState<SystemChecks | null>(null);

  const refreshChecks = useCallback(async () => {
    try {
      const data = await requestJson("/api/system/checks", systemChecksSchema);
      setChecks(data);
    } catch {
      setChecks(null);
    }
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    void refreshChecks();
  }, [snapshot, refreshChecks]);

  const coreChecks = (checks?.items ?? []).filter(
    (item) => item.id !== "privacy" && item.id !== "tls",
  );
  const okCount = coreChecks.filter((item) => item.status === "ok").length;
  const setupAllOk = coreChecks.length > 0 && okCount === coreChecks.length;

  const connectionTone =
    connection.kind === "live" ? "live" : connection.kind === "error" ? "error" : "warn";

  return (
    <main className="min-h-full bg-(--bg-canvas) px-(--space-gutter) py-4 sm:py-5">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <header className="flex flex-col gap-3 border-b border-(--border-subtle) pb-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="hw-card flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] text-(--accent-primary)">
                <Gamepad2 className="h-4.5 w-4.5" strokeWidth={1.5} />
              </div>
              <h1 className="font-display text-lg uppercase tracking-wide text-(--text-primary)">
                Tether Host
              </h1>
            </div>

            <div className="flex items-center gap-1.5 lg:hidden">
              <Badge tone={connection.kind === "live" ? "success" : "warning"}>
                <StatusDot tone={connectionTone} />
                {connection.kind === "live" ? "Live" : "..."}
              </Badge>
              <button
                type="button"
                onClick={prefs.toggleColorScheme}
                aria-label={`Switch to ${prefs.colorScheme === "dark" ? "Light" : "Dark"} mode`}
                className="inline-flex h-7 items-center rounded-[2px] border border-(--border-subtle) bg-(--bg-elevated) px-2 text-(--text-secondary)"
              >
                <Contrast className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          <nav
            aria-label="Host sections"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 rounded-[2px] border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                    active
                      ? "border-(--accent-primary) bg-(--accent-primary) font-semibold text-(--bg-well)"
                      : "border-transparent text-(--text-secondary) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            {coreChecks.length > 0 ? (
              <button
                type="button"
                onClick={() => setTab("setup")}
                className={`inline-flex h-7 items-center gap-1.5 rounded-[2px] border px-2.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                  setupAllOk
                    ? "border-(--border-subtle) bg-(--bg-well) text-(--text-secondary) hover:text-(--text-primary)"
                    : "border-(--accent-amber)/40 bg-(--accent-amber-soft) text-(--accent-amber)"
                }`}
              >
                {setupAllOk ? (
                  <ShieldCheck className="h-3 w-3" strokeWidth={1.5} />
                ) : (
                  <ShieldAlert className="h-3 w-3" strokeWidth={1.5} />
                )}
                {setupAllOk ? `Setup ${okCount}/${coreChecks.length}` : "Setup Needed"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={prefs.toggleColorScheme}
              aria-label={`Switch to ${prefs.colorScheme === "dark" ? "Light" : "Dark"} mode`}
              className="inline-flex h-7 items-center gap-1.5 rounded-[2px] border border-(--border-subtle) bg-(--bg-elevated) px-2.5 font-mono text-[10px] uppercase tracking-wider text-(--text-secondary) transition-colors hover:text-(--text-primary)"
            >
              <Contrast className="h-3 w-3" strokeWidth={1.5} />
              {prefs.colorScheme === "dark" ? "Dark" : "Light"}
            </button>
            <Badge tone={connection.kind === "live" ? "success" : "warning"}>
              <StatusDot tone={connectionTone} />
              {connection.kind === "live"
                ? "Live"
                : connection.kind === "reconnecting"
                  ? `R${connection.attempt}`
                  : connection.kind === "connecting"
                    ? "..."
                    : "Err"}
            </Badge>
            <Badge tone="neutral" className="font-mono">
              <Radio className="h-3 w-3" strokeWidth={1.5} />
              {snapshot?.version ? `v${snapshot.version}` : "v0.3.6"}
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
            description="Start Tether.exe to manage seats, pair phones, and map keyboards."
          />
        ) : (
          <>
            {!snapshot.driver.available ? (
              <DriverBanner driver={snapshot.driver} onOpenSetup={() => setTab("setup")} />
            ) : null}

            {snapshot.anticheatWarning ? (
              <div
                role="alert"
                className="flex flex-col justify-between gap-2 rounded-[2px] border border-(--accent-amber)/40 bg-(--accent-amber-soft) px-4 py-3 text-(length:--text-xs) sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-2 text-(--text-primary)">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-(--accent-amber)" strokeWidth={1.5} />
                  <span>{snapshot.anticheatWarning}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void fetch("/api/keyboard-splitter/uninstall-interception", { method: "POST" }).catch(() =>
                      setActionError("Could not launch Interception uninstaller."),
                    );
                  }}
                  className="shrink-0 rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-(--text-primary) hover:bg-(--bg-elevated)"
                >
                  Uninstall Driver
                </button>
              </div>
            ) : null}

            {tab === "home" ? (
              <div className="grid items-start gap-4 lg:grid-cols-12">
                <div className="lg:col-span-4">
                  <PairingPanel
                    pairUrl={snapshot.pairUrl}
                    deepLink={snapshot.deepLink}
                    lanIps={snapshot.lanIps}
                    port={snapshot.port}
                    pinEnabled={snapshot.pinEnabled}
                    onError={setActionError}
                  />
                </div>
                <div className="flex flex-col gap-4 lg:col-span-8">
                  <ActiveGameBar
                    active={snapshot.activeProfile}
                    profiles={snapshot.profiles}
                    onError={setActionError}
                  />
                  <SlotList
                    slots={snapshot.slots}
                    profiles={snapshot.profiles}
                    onError={setActionError}
                  />
                </div>
              </div>
            ) : null}

            {tab === "keyboard" ? (
              <KeyboardSplitterCard onError={setActionError} />
            ) : null}

            {tab === "profiles" ? (
              <ProfileLibrary
                profiles={snapshot.profiles}
                bindings={snapshot.bindings}
                suggestedProcess={snapshot.activeProfile.processName}
                onError={setActionError}
              />
            ) : null}

            {tab === "setup" ? (
              <div className="grid items-start gap-4 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <SystemSetupCard
                    report={checks}
                    onRefresh={() => void refreshChecks()}
                    onOpenLocalPad={onOpenPad}
                    onError={setActionError}
                  />
                </div>
                <div className="lg:col-span-5">
                  <StreamStatusCard
                    stream={snapshot.stream}
                    audio={snapshot.audio}
                    onError={setActionError}
                  />
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
