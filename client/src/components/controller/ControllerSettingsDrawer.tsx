import { useEffect, useRef, useState } from "react";
import {
  Download,
  Globe,
  HelpCircle,
  Monitor,
  MousePointerClick,
  Move,
  Pencil,
  RotateCcw,
  ScanLine,
  Server,
  X,
} from "lucide-react";
import type { ControllerType } from "@/types/controller";
import type { AutoLabelMeta, ControlContext, ControllerProfile } from "@/types/profile";
import type { StreamQualityPreset, StreamTransport } from "@/types/session";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";
import type { ColorScheme } from "@/hooks/useControllerPrefs";
import type { GyroAimMode } from "@/hooks/useGyroSteering";
import { ActionRow, DrawerSection, SwitchRow } from "@/components/controller/DrawerPrimitives";

interface ControllerSettingsDrawerProps {
  controllerType: ControllerType;
  activeProfile: ControllerProfile;
  profiles: ControllerProfile[];
  followAuto: boolean;
  autoMeta: AutoLabelMeta;
  relabelMode: boolean;
  lookupBusy: boolean;
  showHints: boolean;
  rumbleEnabled: boolean;
  showMacros: boolean;
  showHud: boolean;
  promptTheme: PromptTheme;
  colorScheme: ColorScheme;
  audioEnabled: boolean;
  audioError: string | null;
  editingLayout: boolean;
  showInstallButton: boolean;
  streamEnabled: boolean;
  streamTransport: StreamTransport | "auto";
  streamQuality: StreamQualityPreset;
  overlayOpacity: number;
  floatingStick: boolean;
  slidePress: boolean;
  stickDeadzone: number;
  stickCurve: number;
  gyroMode: GyroAimMode;
  gyroSensitivity: number;
  gyroError: string | null;
  onClose: () => void;
  onChangePreferences: (prefs: {
    controllerType?: ControllerType;
    profileId?: string;
    followAuto?: boolean;
  }) => void;
  onToggleHints: () => void;
  onToggleRumble: () => void;
  onToggleMacros: () => void;
  onToggleHud: () => void;
  onChangePromptTheme: (theme: PromptTheme) => void;
  onChangeColorScheme: (scheme: ColorScheme) => void;
  onToggleAudio: () => void;
  onToggleEditLayout: () => void;
  onOpenLegend: () => void;
  onOpenScan: () => void;
  onLookupOnline: () => void;
  onToggleRelabelMode: () => void;
  onChangeContextMode: (mode: ControlContext) => void;
  onToggleWatcher: () => void;
  onOpenTrackpad: () => void;
  onOpenInstall: () => void;
  onOpenHostSwitcher: () => void;
  onSwitchHost: () => void;
  onResetInputs: () => void;
  onChangeStreamTransport: (transport: StreamTransport | "auto") => void;
  onChangeStreamQuality: (preset: StreamQualityPreset) => void;
  onChangeOverlayOpacity: (opacity: number) => void;
  onToggleFloatingStick: () => void;
  onToggleSlidePress: () => void;
  onChangeStickDeadzone: (value: number) => void;
  onChangeStickCurve: (value: number) => void;
  onChangeGyroMode: (mode: GyroAimMode) => void;
  onChangeGyroSensitivity: (value: number) => void;
}

const QUALITY_OPTIONS: StreamQualityPreset[] = ["720p30", "720p60", "1080p30", "1080p60"];

function shortLayoutName(name: string): string {
  if (name.startsWith("Wrestling")) return "Brawler";
  if (name.startsWith("Minecraft")) return "MC Java";
  if (name.startsWith("Racing")) return "Racing";
  if (name.startsWith("Retro")) return "Retro";
  if (name.startsWith("DualShock")) return "DualShock";
  if (name.startsWith("Xbox")) return "Xbox";
  return name;
}

export function ControllerSettingsDrawer(props: ControllerSettingsDrawerProps) {
  const { activeProfile, profiles, controllerType, followAuto } = props;
  const [confirmReset, setConfirmReset] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncFade = () => {
      setShowBottomFade(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    };
    const raf = window.requestAnimationFrame(syncFade);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncFade) : null;
    observer?.observe(el);
    window.addEventListener("resize", syncFade);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", syncFade);
    };
  }, [props.streamEnabled, activeProfile.layoutKind]);

  const handleResetClick = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    setConfirmReset(false);
    props.onResetInputs();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Controller menu"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          e.preventDefault();
          props.onClose();
        }
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-40 flex justify-end bg-(--bg-well)/70 backdrop-blur-[2px]"
    >
      <aside
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[420px] flex-col border-l border-(--border-strong) bg-(--bg-surface)/92 backdrop-blur-md"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-(--border-subtle) px-4 py-3">
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Menu
          </h2>
          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close menu"
            className="flex h-8 w-8 items-center justify-center rounded-full text-(--text-secondary) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              setShowBottomFade(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
            }}
            className="h-full space-y-3.5 overflow-y-auto px-4 py-3.5"
          >
            <DrawerSection title="Controller">
              <div className="space-y-3 p-1.5">
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                    Device
                  </p>
                  <div className="grid grid-cols-3 gap-1 rounded-[10px] bg-(--bg-surface) p-1">
                    {(["xbox360", "ds4", "kbm"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() =>
                          props.onChangePreferences({
                            controllerType: kind,
                            profileId: kind === "kbm" ? "minecraft-java-kbm" : undefined,
                            followAuto: false,
                          })
                        }
                        className={`rounded-[7px] py-1.5 text-(length:--text-xs) font-medium transition-colors ${
                          controllerType === kind
                            ? "bg-(--accent-primary) text-(--bg-well)"
                            : "text-(--text-secondary) hover:text-(--text-primary)"
                        }`}
                      >
                        {kind === "xbox360" ? "Xbox 360" : kind === "ds4" ? "DualShock" : "KB + Mouse"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-(--border-subtle) pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                        Layout
                      </p>
                      <p className="text-[11px] text-(--text-muted)">
                        {followAuto
                          ? "Auto-tracking active game"
                          : "Manual override active"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onChangePreferences({ followAuto: true })}
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                        followAuto
                          ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                          : "border-(--border-strong) text-(--text-secondary)"
                      }`}
                    >
                      {followAuto ? "Auto (On)" : "Manual"}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {profiles.map((entry) => {
                      const isCurrent = activeProfile.id === entry.id;
                      const styleClass =
                        isCurrent && !followAuto
                          ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                          : isCurrent && followAuto
                            ? "border-dashed border-(--accent-primary)/55 bg-(--bg-surface) text-(--accent-primary)"
                            : "border-(--border-subtle) bg-(--bg-surface) text-(--text-secondary) hover:text-(--text-primary)";
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() =>
                            props.onChangePreferences({
                              profileId: entry.id,
                              controllerType: entry.controllerType,
                              followAuto: false,
                            })
                          }
                          className={`rounded-[9px] border px-2 py-1.5 text-(length:--text-xs) font-medium transition-colors ${styleClass}`}
                        >
                          {shortLayoutName(entry.name)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-(--border-subtle) pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                      Context
                    </p>
                    <span className="rounded-full border border-(--border-subtle) bg-(--bg-well) px-2 py-0.5 font-mono text-[9px] uppercase text-(--text-secondary)">
                      {props.autoMeta.sourceLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-(--bg-surface) p-1">
                    {(["gameplay", "menu"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => props.onChangeContextMode(mode)}
                        className={`rounded-[7px] py-1.5 text-(length:--text-xs) font-medium capitalize transition-colors ${
                          props.autoMeta.contextMode === mode
                            ? "bg-(--accent-primary) text-(--bg-well)"
                            : "text-(--text-secondary) hover:text-(--text-primary)"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </DrawerSection>

            <DrawerSection title="Feedback & HUD">
              <SwitchRow label="Hints" checked={props.showHints} onToggle={props.onToggleHints} />
              <SwitchRow label="Live Prompts" checked={props.autoMeta.watcherEnabled} onToggle={props.onToggleWatcher} />
              <SwitchRow label="Rumble" checked={props.rumbleEnabled} onToggle={props.onToggleRumble} />
              <SwitchRow label="Macros" checked={props.showMacros} onToggle={props.onToggleMacros} />
              <SwitchRow label="HUD" checked={props.showHud} onToggle={props.onToggleHud} />
              <SwitchRow label="Game Audio" checked={props.audioEnabled} onToggle={props.onToggleAudio} />
              <div className="space-y-1.5 px-2 pb-1 pt-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                  Appearance
                </p>
                <div className="grid grid-cols-2 gap-1 rounded-[9px] bg-(--bg-surface) p-1">
                  {(["dark", "light"] as const).map((scheme) => (
                    <button
                      key={scheme}
                      type="button"
                      onClick={() => props.onChangeColorScheme(scheme)}
                      className={`rounded-[6px] py-1 font-mono text-[10px] uppercase transition-colors ${
                        props.colorScheme === scheme
                          ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                          : "text-(--text-secondary) hover:text-(--text-primary)"
                      }`}
                    >
                      {scheme === "dark" ? "Dark" : "Light"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5 px-2 pb-1 pt-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                  Prompt Theme
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-[9px] bg-(--bg-surface) p-1">
                  {(["modern", "pixel", "minimal"] as const).map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => props.onChangePromptTheme(theme)}
                      className={`rounded-[6px] py-1 font-mono text-[10px] uppercase transition-colors ${
                        props.promptTheme === theme
                          ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                          : "text-(--text-secondary) hover:text-(--text-primary)"
                      }`}
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1 space-y-2 border-t border-(--border-subtle) px-2 pb-1.5 pt-2.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                  Touch &amp; Aim Feel
                </p>
                <SwitchRow label="Floating LS" checked={props.floatingStick} onToggle={props.onToggleFloatingStick} />
                <SwitchRow label="Slide-Press ABXY" checked={props.slidePress} onToggle={props.onToggleSlidePress} />
                <label className="flex items-center justify-between gap-3 text-(length:--text-xs) text-(--text-secondary)">
                  <span>Deadzone ({Math.round(props.stickDeadzone * 100)}%)</span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.25}
                    step={0.01}
                    value={props.stickDeadzone}
                    onChange={(e) => props.onChangeStickDeadzone(Number(e.target.value))}
                    className="w-32 accent-(--accent-primary)"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-(length:--text-xs) text-(--text-secondary)">
                  <span>Aim Curve ({props.stickCurve.toFixed(2)}×)</span>
                  <input
                    type="range"
                    min={1}
                    max={2.5}
                    step={0.05}
                    value={props.stickCurve}
                    onChange={(e) => props.onChangeStickCurve(Number(e.target.value))}
                    className="w-32 accent-(--accent-primary)"
                  />
                </label>
                <div className="space-y-1.5 pt-1">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
                    Gyro Aim
                  </p>
                  <div className="grid grid-cols-4 gap-1 rounded-[9px] bg-(--bg-surface) p-1">
                    {(["off", "stick_rs", "racing", "ds4"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => props.onChangeGyroMode(mode)}
                        className={`rounded-[6px] py-1 font-mono text-[10px] uppercase transition-colors ${
                          props.gyroMode === mode
                            ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                            : "text-(--text-secondary) hover:text-(--text-primary)"
                        }`}
                      >
                        {mode === "stick_rs" ? "RS" : mode}
                      </button>
                    ))}
                  </div>
                </div>
                {props.gyroMode !== "off" ? (
                  <label className="flex items-center justify-between gap-3 text-(length:--text-xs) text-(--text-secondary)">
                    <span>Gyro Sens ({props.gyroSensitivity.toFixed(1)}×)</span>
                    <input
                      type="range"
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      value={props.gyroSensitivity}
                      onChange={(e) => props.onChangeGyroSensitivity(Number(e.target.value))}
                      className="w-32 accent-(--accent-primary)"
                    />
                  </label>
                ) : null}
              </div>

              {props.streamEnabled ? (
                <div className="mt-1 space-y-2.5 border-t border-(--border-subtle) px-2 pb-1.5 pt-2.5">
                  <div className="grid grid-cols-4 gap-1 rounded-[9px] bg-(--bg-surface) p-1">
                    {QUALITY_OPTIONS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => props.onChangeStreamQuality(preset)}
                        className={`rounded-[6px] py-1 font-mono text-[10px] ${
                          props.streamQuality === preset
                            ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                            : "text-(--text-secondary)"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-[9px] bg-(--bg-surface) p-1">
                    {(["auto", "fmp4", "mjpeg"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => props.onChangeStreamTransport(mode)}
                        className={`rounded-[6px] py-1 font-mono text-[10px] uppercase ${
                          props.streamTransport === mode
                            ? "bg-(--bg-pressed) text-(--text-primary)"
                            : "text-(--text-muted)"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between gap-3 text-(length:--text-xs) text-(--text-secondary)">
                    <span>Overlay opacity</span>
                    <input
                      type="range"
                      min={0.35}
                      max={1}
                      step={0.05}
                      value={props.overlayOpacity}
                      onChange={(e) => props.onChangeOverlayOpacity(Number(e.target.value))}
                      className="w-36 accent-(--accent-primary)"
                    />
                  </label>
                </div>
              ) : null}
            </DrawerSection>

            <DrawerSection title="Session & Tools">
              <ActionRow icon={<ScanLine className="h-4 w-4" strokeWidth={1.5} />} label="Scan Controls" onClick={props.onOpenScan} />
              <ActionRow icon={<Globe className="h-4 w-4" strokeWidth={1.5} />} label={props.lookupBusy ? "Looking up..." : "Lookup Online"} onClick={props.onLookupOnline} />
              <ActionRow
                icon={<Pencil className="h-4 w-4" strokeWidth={1.5} />}
                label={props.relabelMode ? "Done Relabeling" : "Quick Relabel"}
                onClick={props.onToggleRelabelMode}
              />
              <ActionRow icon={<MousePointerClick className="h-4 w-4" strokeWidth={1.5} />} label="Trackpad" onClick={props.onOpenTrackpad} />
              <ActionRow icon={<Monitor className="h-4 w-4" strokeWidth={1.5} />} label="Host View" onClick={props.onSwitchHost} />
              <ActionRow icon={<Server className="h-4 w-4" strokeWidth={1.5} />} label="Switch Host IP" onClick={props.onOpenHostSwitcher} />
              <ActionRow
                icon={<Move className="h-4 w-4" strokeWidth={1.5} />}
                label={props.editingLayout ? "Done Editing" : "Edit Layout"}
                onClick={props.onToggleEditLayout}
              />
              {props.showInstallButton ? (
                <ActionRow icon={<Download className="h-4 w-4" strokeWidth={1.5} />} label="Install App" onClick={props.onOpenInstall} />
              ) : null}
              <ActionRow icon={<HelpCircle className="h-4 w-4" strokeWidth={1.5} />} label="Controls" onClick={props.onOpenLegend} />
            </DrawerSection>

            {props.gyroError || props.audioError ? (
              <p className="px-1 text-(length:--text-xs) text-(--text-secondary)">
                {props.audioError ?? props.gyroError}
              </p>
            ) : null}
          </div>

          {showBottomFade ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-(--bg-surface) to-transparent"
            />
          ) : null}
        </div>

        <footer className="shrink-0 border-t border-(--border-subtle) bg-(--bg-surface) px-4 py-3">
          <button
            type="button"
            onClick={handleResetClick}
            className={`flex w-full items-center justify-center gap-2 rounded-[12px] border px-4 py-2.5 text-(length:--text-sm) font-semibold transition-colors ${
              confirmReset
                ? "border-(--accent-coral) bg-(--accent-coral)/25 text-(--text-primary)"
                : "border-(--accent-coral)/55 bg-(--accent-coral)/14 text-(--accent-coral) hover:bg-(--accent-coral)/22"
            }`}
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
            <span>{confirmReset ? "Tap again to reset inputs" : "Reset Stuck Inputs"}</span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
