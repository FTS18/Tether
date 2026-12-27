import { useEffect, useState } from "react";
import { RotateCcw, Smartphone } from "lucide-react";
import { setAppOrientation } from "@/lib/orientation";
import {
  overrideButtonHint,
  setControlContext,
  setStreamQuality,
  togglePromptWatcher,
  triggerOnlineLookup,
} from "@/lib/hostApi";
import { useAudioStream } from "@/hooks/useAudioStream";
import { useControllerPrefs } from "@/hooks/useControllerPrefs";
import { useControllerSession } from "@/hooks/useControllerSession";
import { useFullscreen } from "@/hooks/useFullscreen";
import { useGyroSteering } from "@/hooks/useGyroSteering";
import type { GyroAimMode } from "@/hooks/useGyroSteering";
import { useInputPump } from "@/hooks/useInputPump";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { useLayoutEditor } from "@/hooks/useLayoutEditor";
import { useStreamPlayer } from "@/hooks/useStreamPlayer";
import { useWakeLock } from "@/hooks/useWakeLock";
import { ActionLegendModal } from "@/components/controller/ActionLegendModal";
import { CenterMoveCard } from "@/components/controller/CenterMoveCard";
import { ControllerSurface } from "@/components/controller/ControllerSurface";
import { ControllerToolbar } from "@/components/controller/ControllerToolbar";
import { HostSwitcherModal } from "@/components/controller/HostSwitcherModal";
import { InstallModal } from "@/components/controller/InstallModal";
import { PinModal } from "@/components/controller/PinModal";
import { QuickRelabelModal } from "@/components/controller/QuickRelabelModal";
import type { RelabelTarget } from "@/components/controller/QuickRelabelModal";
import { ScanControlsModal } from "@/components/controller/ScanControlsModal";
import { StreamBackdrop } from "@/components/controller/StreamBackdrop";
import { StreamHud } from "@/components/controller/StreamHud";
import { TrackpadModal } from "@/components/controller/TrackpadModal";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import type { StreamQualityPreset, StreamTransport } from "@/types/session";

interface ControllerViewProps {
  onOpenHost: () => void;
  onPairedHost?: (apiBase: string) => void;
}

export function ControllerView({ onOpenHost, onPairedHost }: ControllerViewProps) {
  const prefs = useControllerPrefs();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [relabelMode, setRelabelMode] = useState(false);
  const [relabelTarget, setRelabelTarget] = useState<RelabelTarget | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [trackpadOpen, setTrackpadOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [hostSwitchOpen, setHostSwitchOpen] = useState(false);
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [streamTransport, setStreamTransport] = useState<
    StreamTransport | "auto"
  >("auto");
  const [streamQuality, setStreamQualityState] =
    useState<StreamQualityPreset>("720p30");
  const [overlayOpacity, setOverlayOpacity] = useState(0.75);

  const session = useControllerSession(prefs.rumbleEnabled);
  const hasProfile = Boolean(session.profile);
  useEffect(() => {
    setAppOrientation(hasProfile ? "landscape" : "portrait");
  }, [hasProfile]);
  const pump = useInputPump(session.sendInput);
  const install = useInstallPrompt();
  const fullscreen = useFullscreen();
  const stream = useStreamPlayer(streamEnabled, streamTransport);
  const audio = useAudioStream(prefs.audioEnabled);
  const editor = useLayoutEditor(session.profile?.id ?? "default");
  const isDs4 = session.controllerType === "ds4";
  const gyro = useGyroSteering({
    mode: prefs.gyroMode,
    sensitivity: prefs.gyroSensitivity,
    onSteer: (state) => pump.setStick("left", state),
    onAimStick: (state) => pump.setStick("right", state),
    onMotion: isDs4 ? pump.setMotion : undefined,
  });

  useWakeLock(session.connection.kind === "active" || streamEnabled);

  const handleQualityChange = (preset: StreamQualityPreset) => {
    setStreamQualityState(preset);
    void setStreamQuality(preset).catch(() => undefined);
  };

  const handleChangeGyroMode = async (mode: GyroAimMode) => {
    if (mode === "off") {
      prefs.setGyroMode("off");
      return;
    }
    if (await gyro.requestPermission()) prefs.setGyroMode(mode);
  };

  const handleLookupOnline = () => {
    if (!session.activeGame.processName || lookupBusy) return;
    setLookupBusy(true);
    void triggerOnlineLookup(session.activeGame.processName, session.activeGame.windowTitle)
      .finally(() => setLookupBusy(false));
  };

  const handleSaveRelabel = async (key: string, value: string) => {
    const targetProc = session.activeGame.processName || session.profile?.id || "global";
    await overrideButtonHint(targetProc, key, value);
  };

  if (session.pinRequired) {
    return (
      <main className="h-full bg-(--bg-canvas)">
        <PinModal onSubmit={session.submitPin} />
      </main>
    );
  }

  if (!session.profile) {
    const unreachable =
      session.connection.kind === "error" ||
      (session.connection.kind === "reconnecting" && session.connection.attempt >= 2);
    const title =
      session.connection.kind === "error"
        ? "Could not attach controller"
        : unreachable
          ? `Cannot reach ${session.targetHost || "Tether Host"}`
          : "Connecting to Tether host";
    const description =
      session.connection.kind === "error"
        ? session.connection.message
        : unreachable
          ? "Check Tether Host is open on your PC, both devices share Wi-Fi/hotspot, and firewall setup is allowed."
          : `Waiting for slot assignment from ${session.targetHost || "host"}...`;

    return (
      <main className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<Smartphone className="h-7 w-7" strokeWidth={1.5} />}
          title={title}
          description={description}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {unreachable ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setHostSwitchOpen(true)}
                >
                  Switch Host PC
                </Button>
              ) : null}
              <Button
                variant={unreachable ? "surface" : "primary"}
                size="sm"
                onClick={session.retryConnection}
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                Retry
              </Button>
              {!unreachable ? (
                <Button
                  variant="surface"
                  size="sm"
                  onClick={() => setHostSwitchOpen(true)}
                >
                  Switch Host PC
                </Button>
              ) : null}
            </div>
          }
        />
        {hostSwitchOpen ? (
          <HostSwitcherModal onClose={() => setHostSwitchOpen(false)} onPaired={onPairedHost} />
        ) : null}
      </main>
    );
  }

  const latencyMs =
    session.connection.kind === "active" ? session.connection.latencyMs : null;

  return (
    <main
      data-prompt-theme={prefs.promptTheme}
      className="safe-area-pad relative flex h-dvh flex-col overflow-hidden bg-(--bg-canvas) select-none"
    >
      <StreamBackdrop
        enabled={streamEnabled}
        videoRef={stream.videoRef}
        state={stream.state}
        mjpegUrl={stream.mjpegUrl}
      />

      {!streamEnabled && !editor.editing ? (
        <CenterMoveCard
          profile={session.profile}
          processName={session.activeGame.processName}
          followAuto={session.followAuto}
          autoMeta={session.autoMeta}
          promptTheme={prefs.promptTheme}
          hints={session.buttonHints}
          tips={session.tips}
          showHints={prefs.showHints}
        />
      ) : null}

      <ControllerToolbar
        slot={session.slot}
        slotColor={session.slotColor}
        connection={session.connection}
        controllerType={session.controllerType}
        driverKind={session.driverKind}
        activeProfile={session.profile}
        profiles={session.profiles}
        activeGame={session.activeGame}
        followAuto={session.followAuto}
        autoMeta={session.autoMeta}
        relabelMode={relabelMode}
        lookupBusy={lookupBusy}
        showHints={prefs.showHints}
        rumbleEnabled={prefs.rumbleEnabled}
        showMacros={prefs.showMacros}
        showHud={prefs.showHud}
        promptTheme={prefs.promptTheme}
        colorScheme={prefs.colorScheme}
        audioEnabled={prefs.audioEnabled}
        audioError={audio.error}
        editingLayout={editor.editing}
        updateAvailable={session.updateAvailable}
        drawerOpen={drawerOpen}
        showInstallButton={install.platform !== "installed"}
        isFullscreen={fullscreen.isFullscreen}
        fullscreenSupported={fullscreen.supported}
        streamEnabled={streamEnabled}
        streamState={stream.state}
        streamTransport={streamTransport}
        streamQuality={streamQuality}
        overlayOpacity={overlayOpacity}
        floatingStick={prefs.floatingStick}
        slidePress={prefs.slidePress}
        stickDeadzone={prefs.stickDeadzone}
        stickCurve={prefs.stickCurve}
        gyroMode={prefs.gyroMode}
        gyroSensitivity={prefs.gyroSensitivity}
        gyroError={gyro.error}
        onOpenLegend={() => {
          setDrawerOpen(false);
          setLegendOpen(true);
        }}
        onOpenScan={() => {
          setDrawerOpen(false);
          setScanOpen(true);
        }}
        onLookupOnline={handleLookupOnline}
        onToggleRelabelMode={() => {
          setRelabelMode((prev) => !prev);
          setDrawerOpen(false);
        }}
        onChangeContextMode={(mode) => {
          void setControlContext(mode).catch(() => undefined);
        }}
        onToggleWatcher={() => {
          void togglePromptWatcher(!session.autoMeta.watcherEnabled).catch(() => undefined);
        }}
        onOpenTrackpad={() => {
          setDrawerOpen(false);
          setTrackpadOpen(true);
        }}
        onOpenInstall={() => {
          setDrawerOpen(false);
          setInstallOpen(true);
        }}
        onToggleFullscreen={() => void fullscreen.toggleFullscreen()}
        onOpenHostSwitcher={() => {
          setDrawerOpen(false);
          setHostSwitchOpen(true);
        }}
        onToggleHints={prefs.toggleHints}
        onToggleRumble={prefs.toggleRumble}
        onToggleMacros={prefs.toggleMacros}
        onToggleHud={prefs.toggleHud}
        onChangePromptTheme={prefs.setPromptTheme}
        onChangeColorScheme={prefs.setColorScheme}
        onToggleAudio={prefs.toggleAudio}
        onToggleEditLayout={() => {
          editor.setEditing((prev) => !prev);
          setDrawerOpen(false);
        }}
        onToggleStream={() => setStreamEnabled((prev) => !prev)}
        onToggleDrawer={() => setDrawerOpen((prev) => !prev)}
        onSwitchHost={onOpenHost}
        onResetInputs={() => {
          pump.resetAll();
          setDrawerOpen(false);
        }}
        onChangePreferences={session.updatePreferences}
        onChangeStreamTransport={setStreamTransport}
        onChangeStreamQuality={handleQualityChange}
        onChangeOverlayOpacity={setOverlayOpacity}
        onToggleFloatingStick={prefs.toggleFloatingStick}
        onToggleSlidePress={prefs.toggleSlidePress}
        onChangeStickDeadzone={prefs.setStickDeadzone}
        onChangeStickCurve={prefs.setStickCurve}
        onChangeGyroMode={(mode) => void handleChangeGyroMode(mode)}
        onChangeGyroSensitivity={prefs.setGyroSensitivity}
      />

      <ControllerSurface
        profile={session.profile}
        controllerType={session.controllerType}
        promptTheme={prefs.promptTheme}
        hints={session.buttonHints}
        tips={session.tips}
        combos={session.combos}
        showHints={prefs.showHints}
        showMacros={prefs.showMacros}
        floatingStick={prefs.floatingStick}
        slidePress={prefs.slidePress}
        stickDeadzone={prefs.stickDeadzone}
        stickCurve={prefs.stickCurve}
        opacity={streamEnabled ? overlayOpacity : 1}
        layout={editor.layout}
        editingLayout={editor.editing}
        livePrompts={session.livePrompts}
        relabelMode={relabelMode}
        onRelabel={(key, buttonLabel, currentHint) =>
          setRelabelTarget({ key, buttonLabel, currentHint })
        }
        onFinishRelabel={() => setRelabelMode(false)}
        onUpdateZone={editor.updateZone}
        onResetLayout={editor.resetLayout}
        onFinishEditing={() => editor.setEditing(false)}
        onButton={pump.setButton}
        onDpad={pump.setDpad}
        onStick={pump.setStick}
        onTrigger={pump.setTrigger}
        onTouch={pump.setTouch}
        onRunCombo={pump.runCombo}
      />

      {prefs.showHud && streamEnabled ? (
        <StreamHud stats={stream.stats} latencyMs={latencyMs} />
      ) : null}

      {legendOpen ? (
        <ActionLegendModal
          profile={session.profile}
          controllerType={session.controllerType}
          promptTheme={prefs.promptTheme}
          hints={session.buttonHints}
          tips={session.tips}
          activeGame={session.activeGame}
          onClose={() => setLegendOpen(false)}
        />
      ) : null}

      {scanOpen ? (
        <ScanControlsModal
          processName={session.activeGame.processName}
          pendingMacros={session.autoMeta.pendingMacros}
          onClose={() => setScanOpen(false)}
        />
      ) : null}

      {relabelTarget ? (
        <QuickRelabelModal
          target={relabelTarget}
          processName={session.activeGame.processName}
          onSave={handleSaveRelabel}
          onClose={() => setRelabelTarget(null)}
        />
      ) : null}

      {trackpadOpen ? (
        <TrackpadModal
          pin={session.pinValue}
          streamActive={streamEnabled}
          onClose={() => setTrackpadOpen(false)}
        />
      ) : null}

      {hostSwitchOpen ? (
        <HostSwitcherModal onClose={() => setHostSwitchOpen(false)} onPaired={onPairedHost} />
      ) : null}

      {installOpen ? (
        <InstallModal
          platform={install.platform}
          isSecure={install.isSecure}
          onPromptInstall={() =>
            void install.promptInstall().then(() => setInstallOpen(false))
          }
          onClose={() => setInstallOpen(false)}
        />
      ) : null}
    </main>
  );
}
