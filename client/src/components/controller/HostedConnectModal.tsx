import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink, Info, Radio, Smartphone, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

interface HostedConnectModalProps {
  initialRoom: string;
  onClose: () => void;
}

const HOST_REGEX = /^[a-zA-Z0-9.-]+$/;
const DEFAULT_HOST = "192.168.1.2:8765";
const COPIED_RESET_MS = 1800;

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

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to selection copy for restricted WebViews.
    }
  }
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand("copy");
  el.remove();
  return ok;
}

export function HostedConnectModal({ initialRoom, onClose }: HostedConnectModalProps) {
  const [hostInput, setHostInput] = useState(DEFAULT_HOST);
  const [whyOpen, setWhyOpen] = useState(false);
  const [betaOpen, setBetaOpen] = useState(Boolean(initialRoom));
  const [copied, setCopied] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const signalingUrl = (import.meta.env.VITE_SIGNALING_URL as string | undefined) ?? "";

  useEffect(() => {
    setIsAndroid(/Android/i.test(navigator.userAgent));
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, [onClose]);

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

  const handleCopyHost = async () => {
    const target = hostInput.trim() || DEFAULT_HOST;
    const ok = await copyText(target);
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
  };

  const apkAction = (
    <Button
      variant={isAndroid ? "primary" : "ghost"}
      size="sm"
      className="flex-1 sm:flex-none"
      onClick={handleOpenApk}
    >
      <Smartphone className="h-3.5 w-3.5" strokeWidth={1.5} />
      Open in APK
    </Button>
  );

  const lanAction = (
    <Button
      variant={isAndroid ? "surface" : "primary"}
      size="sm"
      className="flex-1 sm:flex-none"
      onClick={handleOpenLan}
    >
      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
      Open Host URL
    </Button>
  );

  return (
    <div
      className="safe-modal-pad fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-(--bg-scrim) backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-pc-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-[18px] border border-(--border-strong) bg-(--bg-surface) p-5 text-(--text-primary) shadow-(--shadow-hardware)"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id="connect-pc-title" className="text-(length:--text-base) font-semibold">
              Connect to Tether Host
            </h2>
            <button
              type="button"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((open) => !open)}
              className="inline-flex items-center gap-1 text-(length:--text-xs) text-(--text-muted) transition-colors hover:text-(--text-secondary)"
            >
              <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>Why can&apos;t this page connect directly?</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform ${whyOpen ? "rotate-180" : ""}`}
                strokeWidth={1.5}
              />
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connect dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-elevated) text-(--text-secondary) transition-colors hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {whyOpen ? (
          <p className="rounded-[12px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 text-(length:--text-xs) leading-relaxed text-(--text-secondary)">
            Browsers block public HTTPS pages from connecting straight to unsigned local IPs. Open
            your PC&apos;s local URL directly, or pair through the Android APK.
          </p>
        ) : null}

        <div className="space-y-2.5">
          <label
            htmlFor="tether-lan-host"
            className="block font-mono text-(length:--text-xs) text-(--text-secondary)"
          >
            PC LAN Address
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              id="tether-lan-host"
              type="text"
              inputMode="url"
              value={hostInput}
              onChange={(e) => {
                setHostInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder={DEFAULT_HOST}
              className="min-w-0 flex-1 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-sm) text-(--text-primary) outline-none focus:border-(--accent-primary)"
            />
            <button
              type="button"
              onClick={() => void handleCopyHost()}
              aria-label={copied ? "Copied PC LAN address" : "Copy PC LAN address"}
              className="inline-flex h-9.5 shrink-0 items-center gap-1 rounded-[10px] border border-(--border-subtle) bg-(--bg-elevated) px-3 font-mono text-(length:--text-xs) text-(--text-secondary) transition-colors hover:text-(--text-primary)"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-(--accent-emerald)" strokeWidth={1.5} />
                  <span className="text-(--accent-emerald)">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          {error ? <p className="text-(length:--text-xs) text-(--accent-coral)">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            {isAndroid ? apkAction : lanAction}
            {isAndroid ? lanAction : apkAction}
          </div>
        </div>

        <div className="rounded-[12px] bg-(--bg-well)/70 p-3">
          <button
            type="button"
            aria-expanded={betaOpen}
            onClick={() => setBetaOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-(length:--text-xs) text-(--text-secondary)">
              <Radio className="h-3.5 w-3.5" strokeWidth={1.5} />
              Remote Room Code
              <Badge tone="warning">Beta</Badge>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-(--text-muted) transition-transform ${betaOpen ? "rotate-180" : ""}`}
              strokeWidth={1.5}
            />
          </button>

          {betaOpen ? (
            <div className="mt-2.5 space-y-2">
              <input
                id="tether-room-code"
                type="text"
                readOnly
                disabled={!initialRoom}
                value={initialRoom}
                placeholder="Open invite link from Tether.exe"
                className="w-full rounded-[10px] border border-(--border-subtle) bg-(--bg-canvas) px-3 py-2 font-mono text-(length:--text-xs) text-(--text-muted) outline-none disabled:opacity-65"
              />
              <p className="text-(length:--text-xs) leading-relaxed text-(--text-muted)">
                {initialRoom
                  ? "This link is missing its room token. Open the full invite link from Tether.exe, or pair via LAN / APK."
                  : signalingUrl
                    ? "Signaling only — LAN / APK required for direct play. Remote web rooms need the full invite link (with token) from Tether.exe."
                    : "Signaling not configured — LAN / APK required."}
              </p>
            </div>
          ) : null}
        </div>

        <p className="text-center text-(length:--text-xs) text-(--text-muted)">
          Tap outside <span className="hidden sm:inline">or press Esc </span>to close
        </p>
      </div>
    </div>
  );
}
