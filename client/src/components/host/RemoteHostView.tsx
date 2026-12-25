import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Gamepad2, Lock, Shield, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusDot } from "@/components/ui/StatusDot";
import { buildRemoteWsUrl } from "@/lib/remoteConfig";
import { hostStateSchema } from "@/lib/schemas";
import type { ControllerType } from "@/types/controller";
import type { HostStateSnapshot, StreamQualityPreset } from "@/types/session";

const PRESETS: StreamQualityPreset[] = ["720p30", "720p60", "1080p30", "1080p60"];

export function RemoteHostView() {
  const initialParams = useMemo(() => {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const merged = new URLSearchParams(window.location.search);
    if (hash) {
      new URLSearchParams(hash).forEach((v, k) => {
        if (!merged.has(k)) merged.set(k, v);
      });
    }
    return {
      room: (merged.get("room") ?? "").toUpperCase(),
      admin: merged.get("admin") ?? "",
    };
  }, []);

  const [roomInput, setRoomInput] = useState(initialParams.room);
  const [tokenInput, setTokenInput] = useState(initialParams.admin);
  const [activeCreds, setActiveCreds] = useState<{ room: string; admin: string } | null>(
    initialParams.room && initialParams.admin ? initialParams : null,
  );
  const [snapshot, setSnapshot] = useState<HostStateSnapshot | null>(null);
  const [connState, setConnState] = useState<"idle" | "connecting" | "live" | "offline" | "error">("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pinDraft, setPinDraft] = useState("");
  const wsRef = useRef<WebSocket | null>(null);

  const sendCmd = useCallback((action: string, params: Record<string, unknown> = {}) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setErrMsg("Host relay is not connected.");
      return;
    }
    ws.send(JSON.stringify({ type: "admin_cmd", id: crypto.randomUUID(), action, params }));
  }, []);

  useEffect(() => {
    if (!activeCreds) return;
    let disposed = false;
    setConnState("connecting");
    setErrMsg(null);
    const ws = new WebSocket(buildRemoteWsUrl(activeCreds.room, "admin", activeCreds.admin));
    wsRef.current = ws;

    ws.onmessage = (event: MessageEvent<string>) => {
      try {
        const raw = JSON.parse(event.data) as Record<string, unknown>;
        if (raw.type === "signal_ready") {
          setConnState(raw.hostOnline === false ? "offline" : "live");
          return;
        }
        if (raw.type === "host_status") {
          setConnState(raw.online === false ? "offline" : "live");
          return;
        }
        if (raw.type === "admin_res" && raw.ok === false && typeof raw.error === "string") {
          setErrMsg(raw.error);
          return;
        }
        const parsed = hostStateSchema.safeParse(raw);
        if (parsed.success) {
          setSnapshot(parsed.data);
          setConnState("live");
        }
      } catch {
        // Ignore malformed messages.
      }
    };

    ws.onerror = () => {
      if (!disposed) setConnState("error");
    };
    ws.onclose = (ev) => {
      if (disposed) return;
      if (ev.code !== 1000) {
        setConnState("error");
        setErrMsg("Could not authorize with room. Verify room code and admin token.");
      }
    };

    return () => {
      disposed = true;
      ws.close();
      wsRef.current = null;
    };
  }, [activeCreds]);

  if (!activeCreds) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-(--bg-canvas) p-4">
        <Card className="w-full max-w-md space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-well) text-(--accent-primary)">
                <Gamepad2 className="h-4.5 w-4.5" strokeWidth={1.5} />
              </div>
              <div>
                <h1 className="text-(length:--text-base) font-semibold text-(--text-primary)">
                  Tether Remote Host
                </h1>
                <p className="text-(length:--text-xs) text-(--text-secondary)">
                  Manage your Windows PC from any browser.
                </p>
              </div>
            </div>
            <a href="/" className="text-(length:--text-xs) text-(--text-muted) hover:text-(--text-primary)">
              Home
            </a>
          </div>

          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!roomInput.trim() || !tokenInput.trim()) return;
              setActiveCreds({ room: roomInput.trim().toUpperCase(), admin: tokenInput.trim() });
            }}
          >
            <div className="space-y-1">
              <label className="font-mono text-(length:--text-xs) text-(--text-secondary)" htmlFor="rm-code">
                Room Code
              </label>
              <input
                id="rm-code"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                className="w-full rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-sm) text-(--text-primary)"
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-(length:--text-xs) text-(--text-secondary)" htmlFor="rm-token">
                Admin Token
              </label>
              <input
                id="rm-token"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Copy Admin URL from Tether.exe"
                className="w-full rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-sm) text-(--text-primary)"
              />
            </div>
            <Button type="submit" variant="primary" size="sm" className="w-full">
              Connect to Host PC
            </Button>
          </form>
        </Card>
      </main>
    );
  }

  const isReserved = Boolean(snapshot?.slots[0]?.reserved);

  return (
    <main className="min-h-dvh bg-(--bg-canvas) px-4 py-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-surface) text-(--text-secondary)"
              aria-label="Back to Tether site"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
            </a>
            <div>
              <h1 className="text-(length:--text-lg) font-semibold text-(--text-primary)">
                Tether Remote Host · {activeCreds.room}
              </h1>
              <p className="text-(length:--text-xs) text-(--text-secondary)">
                Live authenticated dashboard over Cloudflare Workers relay
              </p>
            </div>
          </div>

          <Badge tone={connState === "live" ? "success" : "warning"}>
            <StatusDot tone={connState === "live" ? "live" : connState === "error" ? "error" : "warn"} />
            {connState}
          </Badge>
        </header>

        {errMsg ? (
          <div
            role="alert"
            className="flex items-center justify-between rounded-[12px] border border-(--accent-coral)/30 bg-(--accent-coral-soft) px-4 py-2 text-(length:--text-xs) text-(--accent-coral)"
          >
            <span>{errMsg}</span>
            <button type="button" onClick={() => setErrMsg(null)} className="underline">
              Dismiss
            </button>
          </div>
        ) : null}

        {!snapshot ? (
          <Card className="p-6 text-center text-(length:--text-sm) text-(--text-secondary)">
            {connState === "offline"
              ? "Host PC is offline. Launch Tether.exe on Windows."
              : "Waiting for live host snapshot..."}
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="flex flex-col gap-5 lg:col-span-5">
              <Card className="space-y-3">
                <h2 className="text-(length:--text-sm) font-semibold text-(--text-primary)">
                  Active Game &amp; Profile
                </h2>
                <p className="font-mono text-(length:--text-xs) text-(--text-secondary)">
                  {snapshot.activeProfile.processName || "Desktop"} · {snapshot.activeProfile.profile.name}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant={snapshot.activeProfile.autoMode ? "primary" : "ghost"}
                    size="sm"
                    onClick={() => sendCmd("set_active_profile", { autoMode: true })}
                  >
                    Auto
                  </Button>
                  {snapshot.profiles.map((p) => (
                    <Button
                      key={p.id}
                      variant={
                        !snapshot.activeProfile.autoMode && snapshot.activeProfile.profile.id === p.id
                          ? "primary"
                          : "ghost"
                      }
                      size="sm"
                      onClick={() => sendCmd("set_active_profile", { autoMode: false, profileId: p.id })}
                    >
                      {p.name}
                    </Button>
                  ))}
                </div>
              </Card>

              <Card className="space-y-3">
                <h2 className="text-(length:--text-sm) font-semibold text-(--text-primary)">
                  Stream &amp; Security
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((preset) => (
                    <Button
                      key={preset}
                      variant="ghost"
                      size="sm"
                      onClick={() => sendCmd("set_stream_quality", { preset })}
                    >
                      {preset}
                    </Button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendCmd("set_pin", { pin: pinDraft });
                    setPinDraft("");
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder={snapshot.pinEnabled ? "Change/clear PIN" : "Set Join PIN"}
                    className="min-w-0 flex-1 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-1.5 font-mono text-(length:--text-xs) text-(--text-primary)"
                  />
                  <Button type="submit" variant="ghost" size="sm">
                    <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Save
                  </Button>
                </form>
              </Card>
            </div>

            <Card className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
                  Controller Seats (P1–P4)
                </h2>
                <div className="flex gap-2">
                  <Button
                    variant={isReserved ? "primary" : "ghost"}
                    size="sm"
                    onClick={() => sendCmd("reserve_p1", { enabled: !isReserved })}
                  >
                    <Shield className="h-3.5 w-3.5" strokeWidth={1.5} />
                    {isReserved ? "P1 Reserved" : "Force Phone P2"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => sendCmd("swap_slots", { slotA: 1, slotB: 2 })}>
                    <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Swap 1/2
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {snapshot.slots.map((slot) => (
                  <div
                    key={slot.slot}
                    className="flex flex-col gap-2.5 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-(length:--text-sm) font-semibold" style={{ color: slot.color }}>
                        P{slot.slot} · {slot.client_label ?? "Empty"}
                      </span>
                      {slot.status !== "empty" && !slot.reserved ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => sendCmd("release_slot", { slot: slot.slot })}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Button>
                      ) : null}
                    </div>
                    {slot.status !== "empty" && !slot.reserved ? (
                      <select
                        value={slot.controller_type}
                        onChange={(e) =>
                          sendCmd("update_slot", {
                            slot: slot.slot,
                            controllerType: e.target.value as ControllerType,
                          })
                        }
                        className="rounded-[8px] border border-(--border-subtle) bg-(--bg-surface) px-2 py-1 font-mono text-(length:--text-xs) text-(--text-primary)"
                      >
                        <option value="xbox360">Xbox 360</option>
                        <option value="ds4">DualShock 4</option>
                      </select>
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>
    </main>
  );
}
