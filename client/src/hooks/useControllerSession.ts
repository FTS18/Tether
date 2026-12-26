import { useCallback, useEffect, useRef, useState } from "react";
import { buildWsUrl, getApiBaseUrl, requestJson } from "@/lib/apiClient";
import { triggerRumble } from "@/lib/haptics";
import { controllerServerMessageSchema, profilesListResponseSchema } from "@/lib/schemas";
import { getClientLabel, getOrCreateClientId, readStorage, writeStorage } from "@/lib/storage";
import type { ActiveGameInfo, ControllerType, DriverKind, InputSnapshot } from "@/types/controller";
import { DEFAULT_AUTO_META, EMPTY_BUTTON_HINTS } from "@/types/profile";
import type { AutoLabelMeta, ButtonHints, ControllerProfile, MacroCombo } from "@/types/profile";
import type { ControllerConnectionState } from "@/types/session";

const HEARTBEAT_MS = 3000;
const MAX_BACKOFF_MS = 4000;
const PIN_STORAGE_KEY = "tether.room_pin";

export function useControllerSession(rumbleEnabled: boolean) {
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const labelRef = useRef<string>(getClientLabel());
  const pinRef = useRef<string>(readStorage(PIN_STORAGE_KEY) ?? "");
  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef<number>(0);
  const rumbleEnabledRef = useRef<boolean>(rumbleEnabled);
  const initialBuildIdRef = useRef<string | null>(null);

  const [connection, setConnection] = useState<ControllerConnectionState>({ kind: "connecting" });
  const [slot, setSlot] = useState<number | null>(null);
  const [slotColor, setSlotColor] = useState<string>("#5ca9e6");
  const [controllerType, setControllerType] = useState<ControllerType>("xbox360");
  const [driverKind, setDriverKind] = useState<DriverKind>("noop");
  const [profile, setProfile] = useState<ControllerProfile | null>(null);
  const [buttonHints, setButtonHints] = useState<ButtonHints>(EMPTY_BUTTON_HINTS);
  const [tips, setTips] = useState<string[]>([]);
  const [combos, setCombos] = useState<MacroCombo[]>([]);
  const [profiles, setProfiles] = useState<ControllerProfile[]>([]);
  const [activeGame, setActiveGame] = useState<ActiveGameInfo>({ processName: "", windowTitle: "" });
  const [autoMeta, setAutoMeta] = useState<AutoLabelMeta>(DEFAULT_AUTO_META);
  const [livePrompts, setLivePrompts] = useState<Record<string, string>>({});
  const [followAuto, setFollowAuto] = useState<boolean>(true);
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);
  const [pinRequired, setPinRequired] = useState<boolean>(false);
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);
  const targetHost =
    typeof window !== "undefined" ? getApiBaseUrl() || window.location.host : "";

  useEffect(() => {
    rumbleEnabledRef.current = rumbleEnabled;
  }, [rumbleEnabled]);

  useEffect(() => {
    void requestJson("/api/profiles", profilesListResponseSchema)
      .then((res) => setProfiles(res.profiles))
      .catch(() => undefined);
  }, []);

  const sendJoin = useCallback((ws: WebSocket) => {
    ws.send(
      JSON.stringify({
        type: "join",
        clientId: clientIdRef.current,
        label: labelRef.current,
        pin: pinRef.current || undefined,
      }),
    );
  }, []);

  useEffect(() => {
    let retryTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;
    let disposed = false;

    const trackBuildId = (nextId?: string) => {
      if (!nextId) return;
      if (initialBuildIdRef.current === null) {
        initialBuildIdRef.current = nextId;
      } else if (initialBuildIdRef.current !== nextId) {
        setUpdateAvailable(true);
      }
    };

    const connect = () => {
      if (disposed) return;
      setConnection(
        attempt === 0
          ? { kind: "connecting" }
          : { kind: "reconnecting", attempt, reason: "Lost connection to host" },
      );

      const ws = new WebSocket(buildWsUrl("/ws/controller"));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        seqRef.current = 0;
        sendJoin(ws);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", ts: performance.now() }));
          }
        }, HEARTBEAT_MS);
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        try {
          const msg = controllerServerMessageSchema.parse(JSON.parse(event.data));
          if (msg.type === "joined") {
            trackBuildId(msg.buildId);
            setPinRequired(false);
            setSlot(msg.slot);
            if (msg.color) setSlotColor(msg.color);
            setControllerType(msg.controllerType);
            setDriverKind(msg.driverKind);
            setProfile(msg.profile);
            setButtonHints(msg.buttonHints ?? msg.profile.buttonHints);
            setTips(msg.tips ?? msg.profile.tips);
            setCombos(msg.combos ?? msg.profile.combos);
            setActiveGame(msg.activeGame);
            if (msg.autoMeta) setAutoMeta(msg.autoMeta);
            setFollowAuto(msg.followAuto);
            setConnection({ kind: "active", latencyMs: null });
          } else if (msg.type === "profile_sync") {
            trackBuildId(msg.buildId);
            setSlot(msg.slot);
            if (msg.color) setSlotColor(msg.color);
            setControllerType(msg.controllerType);
            setProfile(msg.profile);
            setButtonHints(msg.buttonHints ?? msg.profile.buttonHints);
            setTips(msg.tips ?? msg.profile.tips);
            setCombos(msg.combos ?? msg.profile.combos);
            setActiveGame(msg.activeGame);
            if (msg.autoMeta) setAutoMeta(msg.autoMeta);
          } else if (msg.type === "prompt_pulse") {
            const nextMap: Record<string, string> = {};
            for (const item of msg.prompts) {
              nextMap[item.key] = item.label;
            }
            setLivePrompts(nextMap);
          } else if (msg.type === "rumble") {
            if (rumbleEnabledRef.current) triggerRumble(msg.large, msg.small);
          } else if (msg.type === "pong") {
            setConnection({ kind: "active", latencyMs: Math.max(0, Math.round(performance.now() - msg.ts)) });
          } else if (msg.type === "error") {
            if (msg.code === "pin_required") {
              setPinRequired(true);
            } else {
              setConnection({ kind: "error", message: msg.message });
            }
          }
        } catch {
          setConnection({ kind: "error", message: "Received malformed host message." });
        }
      };

      ws.onclose = (event) => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (disposed) return;
        if (event.code === 4002) {
          setSlot(null);
          setConnection({ kind: "error", message: "Slot was released by host." });
          return;
        }
        if (event.code === 4001) {
          setConnection({ kind: "error", message: "Replaced by a newer tab on this device." });
          return;
        }
        attempt += 1;
        setConnection({ kind: "reconnecting", attempt, reason: "Reconnecting to host" });
        retryTimer = window.setTimeout(connect, Math.min(450 * attempt, MAX_BACKOFF_MS));
      };

      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [sendJoin, reconnectNonce]);

  const retryConnection = useCallback(() => {
    setReconnectNonce((prev) => prev + 1);
  }, []);

  const submitPin = useCallback(
    (pin: string) => {
      pinRef.current = pin.trim();
      writeStorage(PIN_STORAGE_KEY, pinRef.current);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        sendJoin(wsRef.current);
      }
    },
    [sendJoin],
  );

  const sendInput = useCallback((state: InputSnapshot) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    seqRef.current += 1;
    ws.send(JSON.stringify({ type: "input", seq: seqRef.current, state }));
  }, []);

  const updatePreferences = useCallback(
    (prefs: { controllerType?: ControllerType; profileId?: string; followAuto?: boolean }) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (typeof prefs.followAuto === "boolean") setFollowAuto(prefs.followAuto);
      ws.send(JSON.stringify({ type: "set_preferences", ...prefs }));
    },
    [],
  );

  return {
    connection,
    slot,
    slotColor,
    controllerType,
    driverKind,
    profile,
    buttonHints,
    tips,
    combos,
    profiles,
    activeGame,
    autoMeta,
    livePrompts,
    followAuto,
    updateAvailable,
    pinRequired,
    pinValue: pinRef.current,
    targetHost,
    retryConnection,
    submitPin,
    sendInput,
    updatePreferences,
  };
}
