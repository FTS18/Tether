import { useCallback, useEffect, useState } from "react";
import { Keyboard, RefreshCw, ShieldAlert, Unlock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { ControllerType } from "@/types/controller";

interface KeyboardDeviceInfo {
  id: string;
  name: string;
  rawHandle: number;
}

interface KeyboardAssignment {
  deviceId: string;
  deviceName: string;
  slot: number;
  controllerType: ControllerType;
  clientId: string;
  seq: number;
}

interface SplitterStatus {
  mode: string;
  blockingAvailable: boolean;
  panicHotkey: string;
  identifyArmed: boolean;
  lastIdentifiedId: string | null;
  devices: KeyboardDeviceInfo[];
  assignments: KeyboardAssignment[];
}

interface KeyboardSplitterCardProps {
  onError: (msg: string) => void;
}

const KEYMAP_LEGEND = [
  ["WASD", "LS"],
  ["Arrows", "D-Pad"],
  ["J / K / L / I", "X / A / B / Y"],
  ["Q / E", "LB / RB"],
  ["Shift / Space", "LT / RT"],
  ["Enter / Tab", "Start / Back"],
] as const;

export function KeyboardSplitterCard({ onError }: KeyboardSplitterCardProps) {
  const [status, setStatus] = useState<SplitterStatus | null>(null);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [selectedSlot, setSelectedSlot] = useState(2);
  const [selectedType, setSelectedType] = useState<ControllerType>("xbox360");
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/keyboard-splitter/status");
      if (!res.ok) return;
      const data = (await res.json()) as SplitterStatus;
      setStatus(data);
      if (data.lastIdentifiedId) {
        setSelectedDevice(data.lastIdentifiedId);
      } else if (data.devices.length > 0 && !data.devices.some((d) => d.id === selectedDevice)) {
        setSelectedDevice(data.devices[data.devices.length - 1]?.id ?? "");
      }
    } catch {
      // Host restarting or offline; ignore silently.
    }
  }, [selectedDevice]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.identifyArmed) return;
    const timer = window.setInterval(() => void loadStatus(), 600);
    return () => window.clearInterval(timer);
  }, [status?.identifyArmed, loadStatus]);

  const handleIdentify = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/keyboard-splitter/identify", { method: "POST" });
      if (res.ok) setStatus((await res.json()) as SplitterStatus);
    } catch {
      onError("Failed to start keyboard detection.");
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async () => {
    if (!selectedDevice) {
      onError("Select or detect a keyboard first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/keyboard-splitter/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDevice,
          slot: selectedSlot,
          controllerType: selectedType,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok === false) {
        onError(data.error ?? "Failed assigning keyboard.");
      }
      await loadStatus();
    } catch {
      onError("Failed assigning keyboard.");
    } finally {
      setBusy(false);
    }
  };

  const handleUnassign = async (deviceId: string) => {
    try {
      const res = await fetch("/api/keyboard-splitter/unassign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      if (res.ok) setStatus((await res.json()) as SplitterStatus);
    } catch {
      onError("Failed removing keyboard mapping.");
    }
  };

  const handleUnlockAll = async () => {
    try {
      const res = await fetch("/api/keyboard-splitter/unlock-all", { method: "POST" });
      if (res.ok) setStatus((await res.json()) as SplitterStatus);
    } catch {
      onError("Failed unlocking mapped keyboards.");
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-(--accent-primary)" strokeWidth={1.5} />
          <h2 className="text-(length:--text-sm) font-semibold text-(--text-primary)">
            Keyboard Splitter
          </h2>
          <Badge tone="warning">Beta</Badge>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={status?.blockingAvailable ? "success" : "neutral"}>
            {status?.blockingAvailable ? "Interception Ready" : "Raw Input Only"}
          </Badge>
          <button
            type="button"
            onClick={() => void loadStatus()}
            aria-label="Refresh keyboards"
            className="rounded-lg border border-(--border-subtle) bg-(--bg-elevated) p-1.5 text-(--text-secondary) hover:text-(--text-primary)"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <p className="text-(length:--text-xs) leading-relaxed text-(--text-secondary)">
        Map a second physical keyboard into a virtual Xbox 360 or DS4 slot using the same WASD
        controls. Panic unlock:{" "}
        <span className="font-mono text-(--text-primary)">
          {status?.panicHotkey ?? "Ctrl+Alt+Shift+K"}
        </span>
        .
      </p>

      {!status?.blockingAvailable ? (
        <div className="flex items-start gap-2 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 text-[11px] text-(--text-muted)">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-(--accent-amber)" strokeWidth={1.5} />
          <span>
            Raw Input reads keyboards separately in the background, but does not block raw OS keys.
            For full same-keys blocking (like reWASD), install the optional Interception driver
            separately — note that EAC/Vanguard/BattlEye anti-cheat games may reject it.
          </span>
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-12">
        <select
          aria-label="Select physical keyboard"
          value={selectedDevice}
          onChange={(e) => setSelectedDevice(e.target.value)}
          className="h-9 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-2.5 font-mono text-(length:--text-xs) text-(--text-primary) outline-none focus:border-(--accent-primary) sm:col-span-6"
        >
          {(status?.devices ?? []).length === 0 ? (
            <option value="">No keyboards detected</option>
          ) : (
            (status?.devices ?? []).map((dev) => (
              <option key={dev.id} value={dev.id}>
                {dev.name}
              </option>
            ))
          )}
        </select>

        <select
          aria-label="Target player slot"
          value={selectedSlot}
          onChange={(e) => setSelectedSlot(Number(e.target.value))}
          className="h-9 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-2 font-mono text-(length:--text-xs) text-(--text-primary) outline-none sm:col-span-2"
        >
          <option value={2}>P2</option>
          <option value={3}>P3</option>
          <option value={4}>P4</option>
        </select>

        <select
          aria-label="Virtual controller type"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value as ControllerType)}
          className="h-9 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-2 font-mono text-(length:--text-xs) text-(--text-primary) outline-none sm:col-span-4"
        >
          <option value="xbox360">Xbox 360</option>
          <option value="ds4">DualShock 4</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={busy || !selectedDevice} onClick={() => void handleAssign()}>
          Map to P{selectedSlot}
        </Button>
        <Button variant="surface" size="sm" disabled={busy} onClick={() => void handleIdentify()}>
          {status?.identifyArmed ? "Press any key on KBD #2..." : "Detect Key"}
        </Button>
        {(status?.assignments.length ?? 0) > 0 ? (
          <Button variant="danger" size="sm" onClick={() => void handleUnlockAll()}>
            <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} />
            Unlock All
          </Button>
        ) : null}
      </div>

      {(status?.assignments.length ?? 0) > 0 ? (
        <div className="space-y-1.5 border-t border-(--border-subtle) pt-2.5">
          {status?.assignments.map((item) => (
            <div
              key={item.deviceId}
              className="flex items-center justify-between gap-2 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-1.5 text-(length:--text-xs)"
            >
              <span className="truncate font-mono text-(--text-primary)">
                P{item.slot} · {item.deviceName} ({item.controllerType === "ds4" ? "DS4" : "X360"})
              </span>
              <button
                type="button"
                onClick={() => void handleUnassign(item.deviceId)}
                className="shrink-0 font-mono text-[11px] text-(--accent-coral) hover:underline"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-1.5 border-t border-(--border-subtle) pt-2.5 sm:grid-cols-3">
        {KEYMAP_LEGEND.map(([keys, out]) => (
          <div
            key={keys}
            className="flex items-center justify-between gap-1 rounded-[8px] bg-(--bg-well)/70 px-2 py-1 font-mono text-[10px]"
          >
            <span className="text-(--accent-primary)">{keys}</span>
            <span className="text-(--text-muted)">{out}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
