import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, HelpCircle, Link2, RotateCw, X } from "lucide-react";
import { CenterMoveCard } from "@/components/controller/CenterMoveCard";
import { ControllerSurface } from "@/components/controller/ControllerSurface";
import { HostedConnectModal } from "@/components/controller/HostedConnectModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { StatusDot } from "@/components/ui/StatusDot";
import { DEFAULT_LAYOUT_MAP } from "@/hooks/useLayoutEditor";
import { buildMoveCardEntries } from "@/lib/directionalHints";
import { DEMO_PROFILES } from "@/lib/demoProfiles";
import { triggerHaptic } from "@/lib/haptics";
import { readStorage, writeStorage } from "@/lib/storage";
import type { ButtonName, StickState } from "@/types/controller";
import type { MacroCombo } from "@/types/profile";

const FALLBACK_PROFILE = DEMO_PROFILES[0]!;
const DEADZONE_KEY = "tether.stick.deadzone";

export function HostedPreviewView() {
  const initialRoom = useMemo(() => {
    if (typeof window === "undefined") return "";
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const q = new URLSearchParams(hash || window.location.search);
    return (q.get("room") ?? "").toUpperCase();
  }, []);

  const [profileId, setProfileId] = useState(FALLBACK_PROFILE.id);
  const [connectOpen, setConnectOpen] = useState(Boolean(initialRoom));
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [deadzone, setDeadzone] = useState<number>(() => {
    const raw = Number(readStorage(DEADZONE_KEY) ?? "0.08");
    return Number.isFinite(raw) ? Math.min(0.25, Math.max(0.02, raw)) : 0.08;
  });
  const toastTimerRef = useRef<number | null>(null);
  const lastHintAtRef = useRef(0);

  const profile = DEMO_PROFILES.find((item) => item.id === profileId) ?? FALLBACK_PROFILE;
  const manualEntries = buildMoveCardEntries(profile.tips, profile.buttonHints, profile.buttonLabels, 16);
  const modalOpen = connectOpen || helpOpen;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!helpOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelpOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [helpOpen]);

  const notifyPreviewTap = (label: string) => {
    const now = performance.now();
    if (now - lastHintAtRef.current < 1800) return;
    lastHintAtRef.current = now;
    setToast(`${label} · Preview only — tap Connect PC to send inputs`);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  };

  const handleLandscapeLock = async () => {
    try {
      await document.documentElement.requestFullscreen?.();
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (mode: "landscape") => Promise<void>;
      };
      await orient.lock?.("landscape");
    } catch {
      setToast("Rotate your phone sideways for two-thumb spacing.");
      window.setTimeout(() => setToast(null), 2200);
    }
  };

  const handleDeadzone = (next: number) => {
    setDeadzone(next);
    writeStorage(DEADZONE_KEY, String(next));
  };

  const handleButton = (button: ButtonName, pressed: boolean) => {
    if (!pressed) return;
    triggerHaptic(10);
    notifyPreviewTap(button.toUpperCase());
  };

  const handleDpad = (dirs: ButtonName[]) => {
    if (dirs.length === 0) return;
    triggerHaptic(8);
    notifyPreviewTap(dirs.map((d) => d.replace("dpad_", "").toUpperCase()).join("+"));
  };

  const handleStick = (side: "left" | "right", state: StickState) => {
    if (Math.hypot(state.x, state.y) > 0.35) {
      notifyPreviewTap(side === "left" ? "LS" : "RS");
    }
  };

  const handleTrigger = (side: "lt" | "rt", value: number) => {
    if (value > 0.25) notifyPreviewTap(side.toUpperCase());
  };

  const handleRunCombo = (combo: MacroCombo) => {
    triggerHaptic(20);
    notifyPreviewTap(combo.label);
  };

  return (
    <main
      data-prompt-theme="modern"
      className="safe-area-pad relative flex h-dvh flex-col overflow-hidden bg-(--bg-canvas) select-none"
    >
      <div
        aria-hidden={modalOpen}
        className={`flex min-h-0 flex-1 flex-col ${modalOpen ? "pointer-events-none overflow-hidden" : ""}`}
      >
        <CenterMoveCard
        profile={profile}
        processName=""
        followAuto={false}
        autoMeta={{
          source: "preset",
          sourceLabel: "Preview",
          confidence: 1,
          contextMode: "gameplay",
          pendingMacros: [],
          watcherEnabled: false,
        }}
        promptTheme="modern"
        hints={profile.buttonHints}
        tips={profile.tips}
        showHints={true}
        footerHint="Preview only · tap Connect PC to play live"
      />

      {/* Single-row hardware header so presets never push triggers into the thumb zone. */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-2.5 pt-2 pb-1.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <a
            href="/"
            aria-label="Back to Tether home"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 text-(length:--text-xs) text-(--text-secondary) hover:text-(--text-primary)"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Tether</span>
          </a>

          <select
            id="tether-preset-select"
            name="preset"
            aria-label="Controller layout preset"
            value={profile.id}
            onChange={(e) => setProfileId(e.target.value)}
            className="h-8 min-w-28 max-w-44 flex-1 rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 font-mono text-(length:--text-xs) text-(--text-primary) outline-none focus:border-(--accent-primary)"
          >
            {DEMO_PROFILES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>

          <span className="hidden shrink-0 sm:inline-flex">
            <Badge tone="warning">
              <StatusDot tone="warn" />
              Preview
            </Badge>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Open controls manual and calibration"
            className="inline-flex h-8 items-center justify-center rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 text-(--text-secondary) hover:text-(--text-primary)"
          >
            <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => void handleLandscapeLock()}
            aria-label="Lock landscape fullscreen"
            className="inline-flex h-8 items-center justify-center rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 text-(--text-secondary) hover:text-(--text-primary) sm:hidden"
          >
            <RotateCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
            <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Connect PC</span>
            <span className="sm:hidden">Connect</span>
          </Button>
        </div>
      </header>

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-14 left-1/2 z-40 -translate-x-1/2 rounded-full border border-(--border-strong) bg-(--bg-surface)/95 px-3 py-1 font-mono text-[10px] text-(--text-primary)"
        >
          {toast}
        </div>
      ) : null}

      <ControllerSurface
        profile={profile}
        controllerType={profile.controllerType}
        promptTheme="modern"
        hints={profile.buttonHints}
        tips={profile.tips}
        combos={profile.combos}
        showHints={true}
        showMacros={profile.combos.length > 0}
        opacity={1}
        layout={DEFAULT_LAYOUT_MAP}
        editingLayout={false}
        livePrompts={{}}
        relabelMode={false}
        onRelabel={() => undefined}
        onFinishRelabel={() => undefined}
        onUpdateZone={() => undefined}
        onResetLayout={() => undefined}
        onFinishEditing={() => undefined}
        onButton={handleButton}
        onDpad={handleDpad}
        onStick={handleStick}
        onTrigger={handleTrigger}
        onRunCombo={handleRunCombo}
      />
      </div>

      {helpOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Controls manual and stick calibration"
          className="safe-modal-pad fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-(--bg-scrim) backdrop-blur-md"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-[18px] border border-(--border-strong) bg-(--bg-surface) p-5 shadow-(--shadow-hardware)"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
                {profile.name} — Controls &amp; Tuning
              </h2>
              <button
                type="button"
                aria-label="Close help"
                onClick={() => setHelpOpen(false)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-elevated) text-(--text-secondary) hover:text-(--text-primary)"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {manualEntries.map((entry) => (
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
                onChange={(e) => handleDeadzone(Number(e.target.value))}
                aria-label="Analog stick deadzone"
                className="w-full accent-(--accent-primary)"
              />
            </div>
          </div>
        </div>
      ) : null}

      {connectOpen ? (
        <HostedConnectModal initialRoom={initialRoom} onClose={() => setConnectOpen(false)} />
      ) : null}
    </main>
  );
}
