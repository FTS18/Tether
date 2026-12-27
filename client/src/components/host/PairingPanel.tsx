import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Lock, Unlock } from "lucide-react";
import QRCode from "qrcode";
import { setRoomPin } from "@/lib/hostApi";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

interface PairingPanelProps {
  pairUrl: string;
  deepLink?: string;
  lanIps: string[];
  port: number;
  pinEnabled: boolean;
  onError: (msg: string) => void;
}

export function PairingPanel({
  pairUrl,
  deepLink,
  lanIps,
  port,
  pinEnabled,
  onError,
}: PairingPanelProps) {
  const [qrMode, setQrMode] = useState<"web" | "apk">(deepLink ? "apk" : "web");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const activeQrTarget = qrMode === "apk" && deepLink ? deepLink : pairUrl;

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(activeQrTarget, {
      margin: 1,
      width: 220,
      // Dark-on-light QR scans reliably across Android and iOS cameras in both themes.
      color: { dark: "#121212", light: "#f7f7f7" },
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

  const applyPin = async (pin: string) => {
    try {
      await setRoomPin(pin);
      setPinDraft("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update room PIN.");
    }
  };

  return (
    <Card className="flex flex-col gap-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Pair Phone
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Same Wi-Fi or mobile hotspot.
          </p>
        </div>
        <Badge tone={pinEnabled ? "success" : "neutral"}>
          {pinEnabled ? (
            <Lock className="h-3 w-3" strokeWidth={1.5} />
          ) : (
            <Unlock className="h-3 w-3" strokeWidth={1.5} />
          )}
          {pinEnabled ? "PIN" : "Open"}
        </Badge>
      </div>

      {deepLink ? (
        <div className="grid grid-cols-2 gap-1 rounded-[2px] border border-(--border-subtle) bg-(--bg-well) p-1">
          <button
            type="button"
            onClick={() => setQrMode("apk")}
            className={`rounded-[2px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
              qrMode === "apk"
                ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                : "text-(--text-secondary) hover:text-(--text-primary)"
            }`}
          >
            APK Link
          </button>
          <button
            type="button"
            onClick={() => setQrMode("web")}
            className={`rounded-[2px] py-1 font-mono text-[10px] uppercase tracking-wider transition-colors ${
              qrMode === "web"
                ? "bg-(--accent-primary) font-semibold text-(--bg-well)"
                : "text-(--text-secondary) hover:text-(--text-primary)"
            }`}
          >
            Browser URL
          </button>
        </div>
      ) : null}

      <div className="flex items-center justify-center rounded-[2px] border border-(--border-subtle) bg-(--bg-well) p-4">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`QR code linking to ${activeQrTarget}`}
            className="h-44 w-44 rounded-[2px]"
          />
        ) : (
          <div className="flex h-44 w-44 items-center justify-center font-mono text-(length:--text-xs) text-(--text-muted)">
            Generating QR...
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-[2px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
        <code className="min-w-0 truncate font-mono text-(length:--text-xs) text-(--text-primary)">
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

      <button
        type="button"
        onClick={() => setShowMore((prev) => !prev)}
        aria-expanded={showMore}
        className="flex items-center justify-between rounded-[2px] border border-(--border-subtle) bg-(--bg-well) px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-(--text-secondary) hover:text-(--text-primary)"
      >
        <span>{showMore ? "Hide PIN & Extra IPs" : "More · PIN & IPs"}</span>
        {showMore ? (
          <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
        )}
      </button>

      {showMore ? (
        <div className="space-y-2.5 border-t border-(--border-subtle) pt-2.5">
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
              className="min-w-0 flex-1 rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-3 py-1.5 font-mono text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted)"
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
                  className="rounded-[2px] border border-(--border-subtle) bg-(--bg-elevated) px-2.5 py-0.5 font-mono text-(length:--text-xs) text-(--text-secondary)"
                >
                  {ip}:{port}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
