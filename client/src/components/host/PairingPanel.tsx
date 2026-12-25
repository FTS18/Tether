import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Lock, Unlock } from "lucide-react";
import QRCode from "qrcode";
import { setRoomPin } from "@/lib/hostApi";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

interface PairingPanelProps {
  pairUrl: string;
  deepLink?: string;
  roomCode?: string;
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
  lanIps,
  port,
  pinEnabled,
  onOpenLocalPad,
  onError,
}: PairingPanelProps) {
  const [qrMode, setQrMode] = useState<"web" | "apk">("web");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const activeQrTarget = qrMode === "apk" && deepLink ? deepLink : pairUrl;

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
      await navigator.clipboard.writeText(pairUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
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

      {deepLink ? (
        <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) p-1">
          {(["web", "apk"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setQrMode(mode)}
              className={`rounded-[7px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                qrMode === mode
                  ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                  : "text-(--text-secondary) hover:text-(--text-primary)"
              }`}
            >
              {mode === "web" ? "Browser URL" : "APK Deep-Link"}
            </button>
          ))}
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

      {roomCode ? (
        <div className="flex items-center justify-between rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-1.5 text-(length:--text-xs)">
          <span className="text-(--text-muted)">Room code (WebRTC)</span>
          <code className="font-mono font-semibold tracking-wider text-(--text-primary)">
            {roomCode}
          </code>
        </div>
      ) : null}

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
