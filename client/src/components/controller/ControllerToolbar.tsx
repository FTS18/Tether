import {
  Cast,
  Maximize2,
  Minimize2,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type {
  ActiveGameInfo,
  ControllerType,
  DriverKind,
} from "@/types/controller";
import type { AutoLabelMeta, ControlContext, ControllerProfile } from "@/types/profile";
import type {
  ControllerConnectionState,
  StreamPlayerState,
  StreamQualityPreset,
  StreamTransport,
} from "@/types/session";
import { ControllerSettingsDrawer } from "@/components/controller/ControllerSettingsDrawer";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";
import type { ColorScheme } from "@/hooks/useControllerPrefs";
import type { GyroAimMode } from "@/hooks/useGyroSteering";
import { StatusDot } from "@/components/ui/StatusDot";

interface ControllerToolbarProps {
  slot: number | null;
  slotColor: string;
  connection: ControllerConnectionState;
  controllerType: ControllerType;
  driverKind: DriverKind;
  activeProfile: ControllerProfile;
  profiles: ControllerProfile[];
  activeGame: ActiveGameInfo;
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
  updateAvailable: boolean;
  drawerOpen: boolean;
  showInstallButton: boolean;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  streamEnabled: boolean;
  streamState: StreamPlayerState;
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
  onOpenLegend: () => void;
  onOpenScan: () => void;
  onLookupOnline: () => void;
  onToggleRelabelMode: () => void;
  onChangeContextMode: (mode: ControlContext) => void;
  onToggleWatcher: () => void;
  onOpenTrackpad: () => void;
  onOpenInstall: () => void;
  onToggleFullscreen: () => void;
  onOpenHostSwitcher: () => void;
  onToggleHints: () => void;
  onToggleRumble: () => void;
  onToggleMacros: () => void;
  onToggleHud: () => void;
  onChangePromptTheme: (theme: PromptTheme) => void;
  onChangeColorScheme: (scheme: ColorScheme) => void;
  onToggleAudio: () => void;
  onToggleEditLayout: () => void;
  onToggleStream: () => void;
  onToggleDrawer: () => void;
  onSwitchHost: () => void;
  onResetInputs: () => void;
  onChangePreferences: (prefs: {
    controllerType?: ControllerType;
    profileId?: string;
    followAuto?: boolean;
  }) => void;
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

export function ControllerToolbar(props: ControllerToolbarProps) {
  const { slot, slotColor, connection, streamEnabled } = props;
  const statusTone =
    connection.kind === "active"
      ? "live"
      : connection.kind === "error"
        ? "error"
        : "warn";
  const statusLabel =
    connection.kind === "active"
      ? connection.latencyMs !== null
        ? `${connection.latencyMs}ms`
        : "Live"
      : connection.kind === "reconnecting"
        ? `R${connection.attempt}`
        : connection.kind === "connecting"
          ? "..."
          : "Err";

  return (
    <>
      <header className="relative z-20 flex w-full items-center justify-between gap-1.5 px-1 py-1.5 sm:px-3">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          <span
            style={{ borderColor: slotColor, color: slotColor }}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border bg-(--bg-well) px-2 font-mono text-[11px] font-semibold whitespace-nowrap"
          >
            <span
              aria-hidden="true"
              style={{ backgroundColor: slotColor }}
              className="h-2 w-2 rounded-full"
            />
            {slot !== null ? `P${slot}` : "--"}
          </span>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-(--border-subtle) bg-(--bg-well) px-2 font-mono text-[11px] text-(--text-secondary) whitespace-nowrap">
            <StatusDot tone={statusTone} />
            <span>{statusLabel}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {props.updateAvailable ? (
            <button
              type="button"
              onClick={() => window.location.reload()}
              aria-label="Reload updated app"
              className="hw-cap inline-flex h-8 items-center gap-1 rounded-full border-(--accent-primary)/60 px-2 text-[11px] font-medium text-(--accent-primary) whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Update</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={props.onToggleStream}
            aria-pressed={streamEnabled}
            className={`hw-cap inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap ${
              streamEnabled
                ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                : "text-(--text-primary)"
            }`}
          >
            <Cast className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{streamEnabled ? "Live" : "Stream"}</span>
          </button>

          {props.fullscreenSupported ? (
            <button
              type="button"
              onClick={props.onToggleFullscreen}
              aria-pressed={props.isFullscreen}
              className={`hw-cap inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap ${
                props.isFullscreen
                  ? "border-(--accent-primary)/70 text-(--accent-primary)"
                  : "text-(--text-primary)"
              }`}
            >
              {props.isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              <span>{props.isFullscreen ? "Exit" : "Full"}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={props.onToggleDrawer}
            aria-expanded={props.drawerOpen}
            className="hw-cap inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-(--text-primary) whitespace-nowrap"
          >
            {props.drawerOpen ? (
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            <span>Menu</span>
          </button>
        </div>
      </header>

      {props.drawerOpen ? (
        <ControllerSettingsDrawer
          controllerType={props.controllerType}
          activeProfile={props.activeProfile}
          profiles={props.profiles}
          followAuto={props.followAuto}
          autoMeta={props.autoMeta}
          relabelMode={props.relabelMode}
          lookupBusy={props.lookupBusy}
          showHints={props.showHints}
          rumbleEnabled={props.rumbleEnabled}
          showMacros={props.showMacros}
          showHud={props.showHud}
          promptTheme={props.promptTheme}
          colorScheme={props.colorScheme}
          audioEnabled={props.audioEnabled}
          audioError={props.audioError}
          editingLayout={props.editingLayout}
          showInstallButton={props.showInstallButton}
          streamEnabled={streamEnabled}
          streamTransport={props.streamTransport}
          streamQuality={props.streamQuality}
          overlayOpacity={props.overlayOpacity}
          floatingStick={props.floatingStick}
          slidePress={props.slidePress}
          stickDeadzone={props.stickDeadzone}
          stickCurve={props.stickCurve}
          gyroMode={props.gyroMode}
          gyroSensitivity={props.gyroSensitivity}
          gyroError={props.gyroError}
          onClose={props.onToggleDrawer}
          onChangePreferences={props.onChangePreferences}
          onToggleHints={props.onToggleHints}
          onToggleRumble={props.onToggleRumble}
          onToggleMacros={props.onToggleMacros}
          onToggleHud={props.onToggleHud}
          onChangePromptTheme={props.onChangePromptTheme}
          onChangeColorScheme={props.onChangeColorScheme}
          onToggleAudio={props.onToggleAudio}
          onToggleEditLayout={props.onToggleEditLayout}
          onOpenLegend={props.onOpenLegend}
          onOpenScan={props.onOpenScan}
          onLookupOnline={props.onLookupOnline}
          onToggleRelabelMode={props.onToggleRelabelMode}
          onChangeContextMode={props.onChangeContextMode}
          onToggleWatcher={props.onToggleWatcher}
          onOpenTrackpad={props.onOpenTrackpad}
          onOpenInstall={props.onOpenInstall}
          onOpenHostSwitcher={props.onOpenHostSwitcher}
          onSwitchHost={props.onSwitchHost}
          onResetInputs={props.onResetInputs}
          onChangeStreamTransport={props.onChangeStreamTransport}
          onChangeStreamQuality={props.onChangeStreamQuality}
          onChangeOverlayOpacity={props.onChangeOverlayOpacity}
          onToggleFloatingStick={props.onToggleFloatingStick}
          onToggleSlidePress={props.onToggleSlidePress}
          onChangeStickDeadzone={props.onChangeStickDeadzone}
          onChangeStickCurve={props.onChangeStickCurve}
          onChangeGyroMode={props.onChangeGyroMode}
          onChangeGyroSensitivity={props.onChangeGyroSensitivity}
        />
      ) : null}
    </>
  );
}
