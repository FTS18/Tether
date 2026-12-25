import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Maximize2, Minimize2, MonitorPlay, MousePointer2, SlidersHorizontal, VideoOff } from "lucide-react";
import { CenterMoveCard } from "@/components/controller/CenterMoveCard";
import { ControllerSurface } from "@/components/controller/ControllerSurface";
import { PinModal } from "@/components/controller/PinModal";
import { RemoteMenuDrawer } from "@/components/controller/RemoteMenuDrawer";
import { TrackpadModal } from "@/components/controller/TrackpadModal";
import type { TrackpadCommand } from "@/lib/trackpadMath";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusDot } from "@/components/ui/StatusDot";
import { useControllerPrefs } from "@/hooks/useControllerPrefs";
import { useFullscreen } from "@/hooks/useFullscreen";
import { useGyroSteering } from "@/hooks/useGyroSteering";
import { useInputPump } from "@/hooks/useInputPump";
import { DEFAULT_LAYOUT_MAP } from "@/hooks/useLayoutEditor";
import { useWakeLock } from "@/hooks/useWakeLock";
import { triggerRumble } from "@/lib/haptics";
import { buildRemoteWsUrl } from "@/lib/remoteConfig";
import { controllerServerMessageSchema } from "@/lib/schemas";
import { getClientLabel, getOrCreateClientId } from "@/lib/storage";
import type { ControllerType, DriverKind, InputSnapshot } from "@/types/controller";
import { DEFAULT_AUTO_META, EMPTY_BUTTON_HINTS } from "@/types/profile";
import type { AutoLabelMeta, ButtonHints, ControllerProfile, MacroCombo } from "@/types/profile";

interface RemotePlayViewProps {
  roomCode: string;
  token: string;
}

const HEARTBEAT_MS = 3000;
const JPEG_HEADER_BYTE = 0x01;

export function RemotePlayView({ roomCode, token }: RemotePlayViewProps) {
  const clientIdRef = useRef(getOrCreateClientId());
  const labelRef = useRef(getClientLabel());
  const wsRef = useRef<WebSocket | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const seqRef = useRef(0);
  const pinRef = useRef("");
  const lastBlobUrlRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [webrtcVideoLive, setWebrtcVideoLive] = useState(false);

  const [status, setStatus] = useState<"connecting" | "active" | "offline" | "error">("connecting");
  const [p2pActive, setP2pActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [slotColor, setSlotColor] = useState("#5ca9e6");
  const [controllerType, setControllerType] = useState<ControllerType>("xbox360");
  const [driverKind, setDriverKind] = useState<DriverKind>("noop");
  const [profile, setProfile] = useState<ControllerProfile | null>(null);
  const [buttonHints, setButtonHints] = useState<ButtonHints>(EMPTY_BUTTON_HINTS);
  const [tips, setTips] = useState<string[]>([]);
  const [combos, setCombos] = useState<MacroCombo[]>([]);
  const [activeGame, setActiveGame] = useState("");
  const [autoMeta, setAutoMeta] = useState<AutoLabelMeta>(DEFAULT_AUTO_META);
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [trackpadOpen, setTrackpadOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [followAuto, setFollowAuto] = useState(true);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const prefs = useControllerPrefs();
  const rumbleEnabledRef = useRef(prefs.rumbleEnabled);

  useEffect(() => {
    rumbleEnabledRef.current = prefs.rumbleEnabled;
  }, [prefs.rumbleEnabled]);

  const sendTrackpad = useCallback((payload: TrackpadCommand) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ ...payload, type: "trackpad", action: payload.type }));
    }
  }, []);

  const sendPreferences = useCallback(
    (patch: { controllerType?: ControllerType; followAuto?: boolean }) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "set_preferences", ...patch }));
      }
      if (typeof patch.followAuto === "boolean") setFollowAuto(patch.followAuto);
      if (patch.controllerType) setControllerType(patch.controllerType);
    },
    [],
  );

  const fullscreen = useFullscreen();
  useWakeLock(status === "active" || streamEnabled);

  const sendInput = useCallback((snapshot: InputSnapshot) => {
    seqRef.current += 1;
    const payload = JSON.stringify({ type: "input", seq: seqRef.current, state: snapshot });
    const dc = dcRef.current;
    if (dc && dc.readyState === "open") {
      dc.send(payload);
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(payload);
  }, []);

  const pump = useInputPump(sendInput);
  const isRacing = profile?.layoutKind === "racing";
  const isDs4 = controllerType === "ds4";
  const gyro = useGyroSteering(
    gyroEnabled && (isRacing || isDs4),
    (state) => {
      if (isRacing) pump.setStick("left", state);
    },
    isDs4 ? pump.setMotion : undefined,
  );

  const handleToggleGyro = async () => {
    if (gyroEnabled) {
      setGyroEnabled(false);
      return;
    }
    if (await gyro.requestPermission()) setGyroEnabled(true);
  };

  const sendJoin = useCallback((ws: WebSocket) => {
    ws.send(
      JSON.stringify({
        type: "join",
        clientId: clientIdRef.current,
        label: `${labelRef.current} (Web)`,
        pin: pinRef.current || undefined,
      }),
    );
  }, []);

  useEffect(() => {
    const videoEl = videoRef.current;
    let disposed = false;
    let pingTimer: number | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      setStatus("connecting");
      const ws = new WebSocket(buildRemoteWsUrl(roomCode, "player", token));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        seqRef.current = 0;
        setErrorMsg(null);
        // Attempt direct UDP P2P DataChannel via str0m on the Rust host; falls back to wss:// relay.
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
        });
        pcRef.current = pc;
        pc.addTransceiver("video", { direction: "recvonly" });
        pc.ontrack = (ev) => {
          if (disposed || ev.track.kind !== "video") return;
          const mediaStream = ev.streams[0] ?? new MediaStream([ev.track]);
          if (videoRef.current) {
            videoRef.current.srcObject = mediaStream;
            void videoRef.current.play().catch(() => undefined);
          }
          setWebrtcVideoLive(true);
        };
        const dc = pc.createDataChannel("gamepad", { ordered: false, maxRetransmits: 0 });
        dcRef.current = dc;
        dc.onopen = () => {
          if (disposed) return;
          setP2pActive(true);
          dc.send(JSON.stringify({ type: "join", clientId: clientIdRef.current }));
        };
        dc.onclose = () => {
          if (!disposed) setP2pActive(false);
        };
        dc.onmessage = (ev: MessageEvent<string>) => {
          try {
            const msg = JSON.parse(ev.data) as { type?: string; ts?: number; large?: number; small?: number };
            if (msg.type === "pong" && typeof msg.ts === "number") {
              setLatencyMs(Math.max(1, Math.round(performance.now() - msg.ts)));
            } else if (msg.type === "rumble" && typeof msg.large === "number" && typeof msg.small === "number") {
              if (rumbleEnabledRef.current) triggerRumble(msg.large, msg.small);
            }
          } catch {
            // Ignore malformed DC frames.
          }
        };
        pc.onicecandidate = (ev) => {
          if (ev.candidate && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ice", candidate: ev.candidate.toJSON() }));
          }
        };
        void pc
          .createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "offer", sdp: offer }));
            }
          })
          .catch(() => undefined);

        pingTimer = window.setInterval(() => {
          const pingMsg = JSON.stringify({ type: "ping", ts: performance.now() });
          if (dcRef.current && dcRef.current.readyState === "open") {
            dcRef.current.send(pingMsg);
          } else if (ws.readyState === WebSocket.OPEN) {
            ws.send(pingMsg);
          }
        }, HEARTBEAT_MS);
      };

      ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        if (event.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(event.data);
          if (bytes.length > 2 && bytes[0] === JPEG_HEADER_BYTE) {
            const blob = new Blob([bytes.subarray(1)], { type: "image/jpeg" });
            const nextUrl = URL.createObjectURL(blob);
            if (lastBlobUrlRef.current) URL.revokeObjectURL(lastBlobUrlRef.current);
            lastBlobUrlRef.current = nextUrl;
            setFrameUrl(nextUrl);
          }
          return;
        }
        try {
          const raw = JSON.parse(event.data) as Record<string, unknown>;
          if (raw.type === "signal_ready") {
            if (raw.hostOnline === false) {
              setStatus("offline");
            }
            sendJoin(ws);
            return;
          }
          if (raw.type === "answer" && raw.sdp && pcRef.current) {
            void pcRef.current
              .setRemoteDescription(raw.sdp as RTCSessionDescriptionInit)
              .catch(() => undefined);
            return;
          }
          if (raw.type === "host_status") {
            if (raw.online === false) setStatus("offline");
            else sendJoin(ws);
            return;
          }
          const parsed = controllerServerMessageSchema.safeParse(raw);
          if (!parsed.success) return;
          const msg = parsed.data;
          if (msg.type === "joined" || msg.type === "profile_sync") {
            setPinRequired(false);
            setStatus("active");
            setSlot(msg.slot);
            if (msg.color) setSlotColor(msg.color);
            setControllerType(msg.controllerType);
            if (msg.type === "joined") setDriverKind(msg.driverKind);
            setProfile(msg.profile);
            setButtonHints(msg.buttonHints ?? msg.profile.buttonHints);
            setTips(msg.tips ?? msg.profile.tips);
            setCombos(msg.combos ?? msg.profile.combos);
            setActiveGame(msg.activeGame.processName || msg.activeGame.windowTitle);
            if (msg.autoMeta) setAutoMeta(msg.autoMeta);
          } else if (msg.type === "rumble") {
            if (rumbleEnabledRef.current) triggerRumble(msg.large, msg.small);
          } else if (msg.type === "pong") {
            setLatencyMs(Math.max(1, Math.round(performance.now() - msg.ts)));
          } else if (msg.type === "error") {
            if (msg.code === "pin_required") setPinRequired(true);
            else setErrorMsg(msg.message);
          }
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onerror = () => {
        if (!disposed) setStatus("error");
      };

      ws.onclose = (ev) => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (disposed) return;
        if (ev.code === 1006 || ev.code === 1000) {
          retryTimer = window.setTimeout(connect, 2500);
        } else {
          setStatus("error");
          setErrorMsg("Invalid room link or expired token.");
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (pingTimer) window.clearInterval(pingTimer);
      if (retryTimer) window.clearTimeout(retryTimer);
      if (lastBlobUrlRef.current) URL.revokeObjectURL(lastBlobUrlRef.current);
      if (videoEl) videoEl.srcObject = null;
      setWebrtcVideoLive(false);
      dcRef.current?.close();
      pcRef.current?.close();
      dcRef.current = null;
      pcRef.current = null;
      wsRef.current?.close();
    };
  }, [roomCode, token, sendJoin]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "stream_sub", enabled: streamEnabled }));
    }
    if (!streamEnabled && lastBlobUrlRef.current) {
      URL.revokeObjectURL(lastBlobUrlRef.current);
      lastBlobUrlRef.current = null;
      setFrameUrl(null);
    }
  }, [streamEnabled]);

  const submitPin = (pin: string) => {
    pinRef.current = pin;
    setPinRequired(false);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendJoin(wsRef.current);
    }
  };

  if (pinRequired) {
    return (
      <main className="h-dvh bg-(--bg-canvas)">
        <PinModal onSubmit={submitPin} />
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="flex h-dvh items-center justify-center bg-(--bg-canvas) p-6">
        <EmptyState
          icon={<MonitorPlay className="h-7 w-7" strokeWidth={1.5} />}
          title={
            status === "offline"
              ? `Host PC offline (${roomCode})`
              : status === "error"
                ? "Could not join remote room"
                : `Joining ${roomCode}...`
          }
          description={
            errorMsg ??
            (status === "offline"
              ? "Start Tether.exe on your Windows PC and keep it running."
              : "Connecting through Tether cloud relay.")
          }
          action={
            <a
              href="/play/"
              className="rounded-[10px] border border-(--border-strong) bg-(--bg-surface) px-3 py-1.5 text-(length:--text-xs) text-(--text-primary)"
            >
              Back to Preview
            </a>
          }
        />
      </main>
    );
  }

  return (
    <main
      data-prompt-theme="modern"
      className="safe-area-pad relative flex h-dvh flex-col overflow-hidden bg-(--bg-canvas) select-none"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={
          streamEnabled && webrtcVideoLive
            ? "pointer-events-none fixed inset-0 z-0 h-full w-full object-contain opacity-95"
            : "hidden"
        }
      />
      {streamEnabled && webrtcVideoLive ? null : streamEnabled && frameUrl ? (
        <img
          src={frameUrl}
          alt="Live PC screen preview"
          className="pointer-events-none fixed inset-0 z-0 h-full w-full object-contain opacity-90"
        />
      ) : (
        <CenterMoveCard
          profile={profile}
          processName={activeGame}
          followAuto={true}
          autoMeta={autoMeta}
          promptTheme="modern"
          hints={buttonHints}
          tips={tips}
          showHints={prefs.showHints}
          footerHint={
            driverKind === "vigem"
              ? `Live remote relay · ${roomCode}`
              : `No ViGEmBus driver detected · ${roomCode}`
          }
        />
      )}

      <header className="relative z-20 flex items-center justify-between gap-2 px-3 pt-2.5 pb-1 sm:px-5">
        <div className="flex items-center gap-2">
          <a
            href="/"
            className="inline-flex items-center gap-1 rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 py-1 text-(length:--text-xs) text-(--text-secondary)"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
          <Badge tone={status === "active" ? "success" : "warning"}>
            <StatusDot tone={status === "active" ? "live" : "warn"} />
            {slot ? `P${slot}` : "..."}
            {p2pActive ? " · P2P" : ""}
            {latencyMs ? ` · ${latencyMs}ms` : ""}
          </Badge>
          <span
            className="hidden h-2 w-2 rounded-full sm:inline-block"
            style={{ backgroundColor: slotColor }}
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTrackpadOpen(true)}
            aria-label="Open LOQ trackpad"
            className="inline-flex items-center gap-1 rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 px-2.5 py-1 text-(length:--text-xs) text-(--text-secondary)"
          >
            <MousePointer2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Pad</span>
          </button>
          <button
            type="button"
            onClick={() => setStreamEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-(length:--text-xs) ${
              streamEnabled
                ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                : "border-(--border-subtle) bg-(--bg-surface)/90 text-(--text-secondary)"
            }`}
          >
            {streamEnabled ? (
              <MonitorPlay className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <VideoOff className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            Stream
          </button>
          <button
            type="button"
            onClick={() => void fullscreen.toggleFullscreen()}
            aria-label="Toggle fullscreen"
            className="inline-flex items-center justify-center rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 p-1.5 text-(--text-secondary)"
          >
            {fullscreen.isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open remote controller menu"
            className="inline-flex items-center justify-center rounded-full border border-(--border-subtle) bg-(--bg-surface)/90 p-1.5 text-(--text-secondary)"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <ControllerSurface
        profile={profile}
        controllerType={controllerType}
        promptTheme="modern"
        hints={buttonHints}
        tips={tips}
        combos={combos}
        showHints={prefs.showHints}
        showMacros={prefs.showMacros && combos.length > 0}
        opacity={streamEnabled ? 0.72 : 1}
        layout={DEFAULT_LAYOUT_MAP}
        editingLayout={false}
        livePrompts={{}}
        relabelMode={false}
        onRelabel={() => undefined}
        onFinishRelabel={() => undefined}
        onUpdateZone={() => undefined}
        onResetLayout={() => undefined}
        onFinishEditing={() => undefined}
        onButton={pump.setButton}
        onDpad={pump.setDpad}
        onStick={pump.setStick}
        onTrigger={pump.setTrigger}
        onTouch={pump.setTouch}
        onRunCombo={pump.runCombo}
      />

      {menuOpen ? (
        <RemoteMenuDrawer
          roomCode={roomCode}
          controllerType={controllerType}
          followAuto={followAuto}
          showHints={prefs.showHints}
          showMacros={prefs.showMacros}
          rumbleEnabled={prefs.rumbleEnabled}
          gyroEnabled={gyroEnabled}
          isRacing={Boolean(isRacing)}
          gyroError={gyro.error}
          p2pActive={p2pActive}
          onChangeDevice={(kind) => sendPreferences({ controllerType: kind, followAuto: false })}
          onSetFollowAuto={(follow) => sendPreferences({ followAuto: follow })}
          onToggleHints={prefs.toggleHints}
          onToggleMacros={prefs.toggleMacros}
          onToggleRumble={prefs.toggleRumble}
          onToggleGyro={() => void handleToggleGyro()}
          onOpenTrackpad={() => {
            setMenuOpen(false);
            setTrackpadOpen(true);
          }}
          onResetInputs={() => {
            pump.resetAll();
            setMenuOpen(false);
          }}
          onClose={() => setMenuOpen(false)}
        />
      ) : null}

      {trackpadOpen ? (
        <TrackpadModal
          pin=""
          customSend={sendTrackpad}
          streamActive={streamEnabled && Boolean(frameUrl)}
          onClose={() => setTrackpadOpen(false)}
        />
      ) : null}
    </main>
  );
}
