import { useMemo, useState } from "react";
import { ArrowLeft, Link2 } from "lucide-react";
import { CenterMoveCard } from "@/components/controller/CenterMoveCard";
import { ControllerSurface } from "@/components/controller/ControllerSurface";
import { HostedConnectModal } from "@/components/controller/HostedConnectModal";
import { Button } from "@/components/ui/Button";
import { DEMO_PROFILES } from "@/lib/demoProfiles";
import { triggerHaptic } from "@/lib/haptics";
import { DEFAULT_LAYOUT_MAP } from "@/hooks/useLayoutEditor";
import type { ButtonName, StickState } from "@/types/controller";
import type { MacroCombo } from "@/types/profile";

function formatStick(side: string, state: StickState): string {
  return `${side}: ${state.x.toFixed(2)}, ${state.y.toFixed(2)}`;
}

const FALLBACK_PROFILE = DEMO_PROFILES[0]!;

export function HostedPreviewView() {
  const initialRoom = useMemo(() => {
    if (typeof window === "undefined") return "";
    return (new URLSearchParams(window.location.search).get("room") ?? "").toUpperCase();
  }, []);

  const [profileId, setProfileId] = useState(FALLBACK_PROFILE.id);
  const [connectOpen, setConnectOpen] = useState(Boolean(initialRoom));
  const [lastEvent, setLastEvent] = useState("Interactive web preview");

  const profile =
    DEMO_PROFILES.find((item) => item.id === profileId) ?? FALLBACK_PROFILE;

  const handleButton = (button: ButtonName, pressed: boolean) => {
    if (pressed) {
      triggerHaptic(12);
      setLastEvent(`${button.toUpperCase()} pressed`);
    }
  };

  const handleDpad = (dirs: ButtonName[]) => {
    if (dirs.length > 0) {
      triggerHaptic(10);
      setLastEvent(dirs.map((d) => d.replace("dpad_", "").toUpperCase()).join(" + "));
    }
  };

  const handleStick = (side: "left" | "right", state: StickState) => {
    if (Math.hypot(state.x, state.y) > 0.15) {
      setLastEvent(formatStick(side === "left" ? "LS" : "RS", state));
    }
  };

  const handleTrigger = (side: "lt" | "rt", value: number) => {
    if (value > 0.1) {
      setLastEvent(`${side.toUpperCase()} ${(value * 100).toFixed(0)}%`);
    }
  };

  const handleRunCombo = (combo: MacroCombo) => {
    triggerHaptic(24);
    setLastEvent(`Macro: ${combo.label}`);
  };

  return (
    <main
      data-prompt-theme="modern"
      className="safe-area-pad relative flex h-dvh flex-col overflow-hidden bg-(--bg-canvas) select-none"
    >
      <CenterMoveCard
        profile={profile}
        processName={lastEvent}
        followAuto={false}
        autoMeta={{
          source: "preset",
          sourceLabel: "Web Preview",
          confidence: 1,
          contextMode: "gameplay",
          pendingMacros: [],
          watcherEnabled: false,
        }}
        promptTheme="modern"
        hints={profile.buttonHints}
        tips={profile.tips}
        showHints={true}
        footerHint="Preview mode — tap Connect PC to pair with Windows"
      />

      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-2 sm:px-5">
        <div className="flex items-center gap-2">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-3 py-1.5 text-(length:--text-xs) text-(--text-secondary) hover:text-(--text-primary)"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            Tether
          </a>
          <div className="flex flex-wrap gap-1">
            {DEMO_PROFILES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setProfileId(item.id)}
                className={`rounded-full border px-2.5 py-1 text-(length:--text-xs) ${
                  item.id === profile.id
                    ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                    : "border-(--border-subtle) bg-(--bg-surface)/80 text-(--text-secondary)"
                }`}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>

        <Button variant="primary" size="sm" onClick={() => setConnectOpen(true)}>
          <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          Connect PC
        </Button>
      </header>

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

      {connectOpen ? (
        <HostedConnectModal
          initialRoom={initialRoom}
          onClose={() => setConnectOpen(false)}
        />
      ) : null}
    </main>
  );
}
