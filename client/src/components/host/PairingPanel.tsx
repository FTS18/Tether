import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Lock, Unlock } from "lucide-react";
import QRCode from "qrcode";
import { setRemoteRelayEnabled, setRoomPin } from "@/lib/hostApi";
import type { RemoteStatus } from "@/types/session";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

interface PairingPanelProps {
  pairUrl: string;
  deepLink?: string;
  roomCode?: string;
  remote?: RemoteStatus;
  lanIps: string[];
  port: number;
  pinEnabled: boolean;
  onOpenLocalPad: () => void;
  onError: (msg: string) => void;
}

export function PairingPanel({
  pairUrl,
  deepLink,
  roomCode,
  remote,
  lanIps,
  port,
  pinEnabled,
  onOpenLocalPad,
  onError,
}: PairingPanelProps) {
  const hasRemote = Boolean(remote?.playUrl);
  const [qrMode, setQrMode] = useState<"web" | "apk" | "public">("web");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const activeQrTarget =
    qrMode === "public" && remote?.playUrl
      ? remote.playUrl
      : qrMode === "apk" && deepLink
        ? deepLink
        : pairUrl;

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(activeQrTarget, {
      margin: 1,
      width: 220,
      color: { dark: "#eef0f4", light: "#1b1e23" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [activeQrTarget]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeQrTarget);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyRemoteHost = async () => {
    if (!remote?.hostUrl) return;
    try {
      await navigator.clipboard.writeText(remote.hostUrl);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 1600);
    } catch {
      setCopiedHost(false);
    }
  };

  const applyPin = async (pin: string) => {
    try {
      await setRoomPin(pin);
      setPinDraft("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update room PIN.");
    }
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Pair Mobile Controller
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Scan from any phone on the same Wi-Fi network.
          </p>
        </div>
        <Badge tone={pinEnabled ? "success" : "neutral"}>
          {pinEnabled ? (
            <Lock className="h-3 w-3" strokeWidth={1.5} />
          ) : (
            <Unlock className="h-3 w-3" strokeWidth={1.5} />
          )}
          {pinEnabled ? "Locked" : "Open"}
        </Badge>
      </div>

      {deepLink || hasRemote ? (
        <div
          className={`grid gap-1 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) p-1 ${
            hasRemote && deepLink ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          <button
            type="button"
            onClick={() => setQrMode("web")}
            className={`rounded-[7px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
              qrMode === "web"
                ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                : "text-(--text-secondary) hover:text-(--text-primary)"
            }`}
          >
            LAN URL
          </button>
          {deepLink ? (
            <button
              type="button"
              onClick={() => setQrMode("apk")}
              className={`rounded-[7px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                qrMode === "apk"
                  ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                  : "text-(--text-secondary) hover:text-(--text-primary)"
              }`}
            >
              APK Link
            </button>
          ) : null}
          {hasRemote ? (
            <button
              type="button"
              onClick={() => setQrMode("public")}
              className={`rounded-[7px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                qrMode === "public"
                  ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                  : "text-(--text-secondary) hover:text-(--text-primary)"
              }`}
            >
              Public Web
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-center rounded-[14px] border border-(--border-subtle) bg-(--bg-well) p-4">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`QR code linking to ${activeQrTarget}`}
            className="h-44 w-44 rounded-[10px]"
          />
        ) : (
          <div className="flex h-44 w-44 items-center justify-center font-mono text-(length:--text-xs) text-(--text-muted)">
            Generating QR...
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
        <code className="truncate font-mono text-(length:--text-xs) text-(--text-primary)">
          {activeQrTarget}
        </code>
        <Button variant="ghost" size="sm" onClick={() => void handleCopy()} aria-label="Copy URL">
          {copied ? (
            <Check className="h-3.5 w-3.5 text-(--accent-emerald)" strokeWidth={1.5} />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
        </Button>
      </div>

      <div className="space-y-1.5 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 text-(length:--text-xs)">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-(--text-primary)">Public Web Relay</span>
            <p className="text-[10px] text-(--text-muted)">
              {remote?.enabled
                ? remote.connected
                  ? `Connected · ${remote.roomCode || roomCode}`
                  : remote.lastError ?? "Connecting..."
                : "Opt-in only (off in LAN-only mode)"}
            </p>
          </div>
          <Button
            variant={remote?.enabled ? "primary" : "ghost"}
            size="sm"
            onClick={() =>
              void setRemoteRelayEnabled(!remote?.enabled).catch((err) =>
                onError(err instanceof Error ? err.message : "Could not toggle relay."),
              )
            }
          >
            {remote?.enabled ? "Disable" : "Enable"}
          </Button>
        </div>
        {remote?.hostUrl ? (
          <div className="flex items-center justify-between gap-2 border-t border-(--border-subtle) pt-1.5">
            <span className="text-(--text-muted)">Remote /host link</span>
            <button
              type="button"
              onClick={() => void handleCopyRemoteHost()}
              className="font-mono text-[10px] text-(--accent-primary) hover:underline"
            >
              {copiedHost ? "Copied!" : "Copy Admin URL"}
            </button>
          </div>
        ) : null}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void applyPin(pinDraft);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          inputMode="numeric"
          maxLength={12}
          value={pinDraft}
          onChange={(e) => setPinDraft(e.target.value)}
          placeholder={pinEnabled ? "New PIN (blank clears)" : "Optional join PIN"}
          aria-label="Room join PIN"
          className="min-w-0 flex-1 rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-1.5 font-mono text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted)"
        />
        <Button type="submit" variant="ghost" size="sm">
          {pinEnabled && !pinDraft.trim() ? "Clear" : "Set PIN"}
        </Button>
      </form>

      {lanIps.length > 1 ? (
        <div className="flex flex-wrap gap-1.5">
          {lanIps.map((ip) => (
            <span
              key={ip}
              className="rounded-full border border-(--border-subtle) bg-(--bg-elevated) px-2.5 py-0.5 font-mono text-(length:--text-xs) text-(--text-secondary)"
            >
              {ip}:{port}
            </span>
          ))}
        </div>
      ) : null}

      <Button variant="surface" onClick={onOpenLocalPad} className="w-full">
        <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
        Open Controller on This Device
      </Button>
    </Card>
  );
}
