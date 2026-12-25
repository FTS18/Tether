import { useState } from "react";
import { ExternalLink, Radio, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface HostedConnectModalProps {
  initialRoom: string;
  onClose: () => void;
}

const HOST_REGEX = /^[a-zA-Z0-9.-]+$/;

function parseLanTarget(raw: string): { url: string; deepLink: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!HOST_REGEX.test(parsed.hostname)) return null;
    const port = parsed.port || "8765";
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    const scheme = parsed.protocol === "http:" ? "http" : "https";
    return {
      url: `${scheme}://${parsed.hostname}:${portNum}/play`,
      deepLink: `tether://pair?host=${encodeURIComponent(parsed.hostname)}&port=${portNum}&scheme=${scheme}`,
    };
  } catch {
    return null;
  }
}

export function HostedConnectModal({ initialRoom, onClose }: HostedConnectModalProps) {
  const [hostInput, setHostInput] = useState("192.168.1.2:8765");
  const [roomInput, setRoomInput] = useState(initialRoom);
  const [error, setError] = useState<string | null>(null);
  const signalingUrl = (import.meta.env.VITE_SIGNALING_URL as string | undefined) ?? "";

  const handleOpenLan = () => {
    const parsed = parseLanTarget(hostInput);
    if (!parsed) {
      setError("Enter a valid host IP or hostname (e.g. 192.168.1.2:8765).");
      return;
    }
    setError(null);
    window.location.assign(parsed.url);
  };

  const handleOpenApk = () => {
    const parsed = parseLanTarget(hostInput);
    if (!parsed) {
      setError("Enter a valid host IP or hostname first.");
      return;
    }
    setError(null);
    window.location.assign(parsed.deepLink);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-pc-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-[18px] border border-(--border-strong) bg-(--bg-surface) p-5 text-(--text-primary)"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="connect-pc-title" className="text-(length:--text-base) font-semibold">
              Connect to Tether Host
            </h2>
            <p className="mt-0.5 text-(length:--text-xs) text-(--text-secondary)">
              Public HTTPS sites cannot connect to unsigned LAN IPs directly, so open your PC
              origin or pair via the Android APK.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connect dialog"
            className="rounded-lg p-1 text-(--text-secondary) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="tether-lan-host"
            className="block font-mono text-(length:--text-xs) text-(--text-secondary)"
          >
            PC LAN Address
          </label>
          <input
            id="tether-lan-host"
            type="text"
            value={hostInput}
            onChange={(e) => setHostInput(e.target.value)}
            placeholder="192.168.1.2:8765"
            className="w-full rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-sm) text-(--text-primary) outline-none focus:border-(--accent-primary)"
          />
          {error ? <p className="text-(length:--text-xs) text-(--accent-coral)">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={handleOpenLan}>
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              Open Host URL
            </Button>
            <Button variant="ghost" size="sm" onClick={handleOpenApk}>
              <Smartphone className="h-3.5 w-3.5" strokeWidth={1.5} />
              Open in APK
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-(--border-subtle) pt-3">
          <label
            htmlFor="tether-room-code"
            className="flex items-center gap-1.5 font-mono text-(length:--text-xs) text-(--text-secondary)"
          >
            <Radio className="h-3.5 w-3.5" strokeWidth={1.5} />
            Remote Room Code (WebRTC)
          </label>
          <input
            id="tether-room-code"
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX"
            className="w-full rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-sm) text-(--text-primary) outline-none focus:border-(--accent-primary)"
          />
          <p className="text-(length:--text-xs) text-(--text-muted)">
            {signalingUrl
              ? `Signaling configured (${signalingUrl}). Host WebRTC media support is in progress.`
              : "Deploy signaling/ on Cloudflare Workers and set VITE_SIGNALING_URL to enable WAN room pairing."}
          </p>
        </div>
      </div>
    </div>
  );
}
