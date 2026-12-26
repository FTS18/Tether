import { useCallback, useEffect, useState } from "react";
import { Camera, RotateCw, Wifi } from "lucide-react";
import {
  buildPlayUrl,
  discoverLanHosts,
  getLastHost,
  isBundledLocalOrigin,
  navigateToHost,
  parseHostTarget,
} from "@/lib/pairing";
import type { DiscoveredHost } from "@/lib/pairing";
import { QrScannerPanel } from "@/components/controller/QrScannerPanel";
import { Button } from "@/components/ui/Button";

interface HostPairingContentProps {
  autoDiscover?: boolean;
  defaultUrl?: string;
}

export function HostPairingContent({
  autoDiscover = false,
  defaultUrl,
}: HostPairingContentProps) {
  const [url, setUrl] = useState(
    () => defaultUrl ?? getLastHost() ?? (isBundledLocalOrigin() ? "" : `${window.location.origin}/play`),
  );
  const [lastHost] = useState<string | null>(() => getLastHost());
  const [scanning, setScanning] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredHost[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const canUseCamera =
    typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  const runDiscovery = useCallback(async (quietWhenEmpty = false) => {
    setDiscovering(true);
    setError(null);
    setStatusNote(null);
    try {
      const list = await discoverLanHosts(1400);
      setDiscovered(list);
      if (list.length === 0 && !quietWhenEmpty) {
        setStatusNote("No Tether PC answered yet. Check Private Wi-Fi and port 8765 / UDP 45876.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan Wi-Fi.");
    } finally {
      setDiscovering(false);
    }
  }, []);

  useEffect(() => {
    if (!autoDiscover) return;
    void runDiscovery(true);
  }, [autoDiscover, runDiscovery]);

  const handleConnect = (target: string) => {
    setError(null);
    navigateToHost(target);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseHostTarget(url);
    if (!target) {
      setError("Enter a valid PC IP (e.g. 192.168.1.5:8765), https:// URL, or tether://pair link.");
      return;
    }
    handleConnect(target);
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
            Hosts on Wi-Fi
          </p>
          <Button
            variant="surface"
            size="sm"
            disabled={discovering}
            onClick={() => void runDiscovery(false)}
          >
            {discovering ? (
              <RotateCw className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Wifi className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            {discovering ? "Scanning..." : "Find PCs"}
          </Button>
        </div>

        {discovered.length > 0 ? (
          <div className="space-y-1.5">
            {discovered.map((item) => {
              const scheme = item.scheme === "http" ? "http" : "https";
              const target = buildPlayUrl(item.host, item.port, scheme);
              return (
                <button
                  key={target}
                  type="button"
                  onClick={() => handleConnect(target)}
                  className="flex w-full items-center justify-between gap-2 rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 text-left transition-colors hover:bg-(--bg-elevated)"
                >
                  <span className="min-w-0 truncate text-(length:--text-xs) font-semibold text-(--text-primary)">
                    {item.name}
                  </span>
                  <code className="shrink-0 font-mono text-[11px] text-(--text-secondary)">
                    {item.host}:{item.port}
                  </code>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[2px] border border-(--border-subtle) bg-(--bg-well) px-3 py-3 text-(length:--text-xs) text-(--text-muted)">
            {discovering
              ? "Listening on UDP 45876 for Tether.exe..."
              : statusNote ?? "Open Tether.exe on your PC and tap Find PCs."}
          </div>
        )}

        {lastHost && discovered.length === 0 ? (
          <button
            type="button"
            onClick={() => handleConnect(lastHost)}
            className="flex w-full items-center justify-between gap-2 rounded-[2px] border border-(--border-subtle) bg-(--bg-elevated) px-3 py-2 text-left text-(length:--text-xs) hover:border-(--border-strong)"
          >
            <span className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
              Last PC
            </span>
            <code className="min-w-0 truncate font-mono text-[11px] text-(--text-primary)">
              {lastHost}
            </code>
          </button>
        ) : null}

        <form onSubmit={handleManualSubmit} className="space-y-2 border-t border-(--border-subtle) pt-2.5">
          <label
            htmlFor="tether-host-input"
            className="block font-mono text-[10px] uppercase tracking-wider text-(--text-muted)"
          >
            Manual IP / URL
          </label>
          <div className="flex gap-2">
            <input
              id="tether-host-input"
              type="text"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="192.168.1.5:8765"
              className="min-w-0 flex-1 rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-3 py-1.5 font-mono text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted)"
            />
            <Button type="submit" variant="primary" size="sm">
              Connect
            </Button>
          </div>
        </form>
      </section>

      <section className="space-y-2.5">
        <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-muted)">
          Scan Host QR
        </p>

        {scanning ? (
          <QrScannerPanel
            onDecoded={(target) => {
              setScanning(false);
              handleConnect(target);
            }}
            onError={(msg) => setError(msg)}
            onStop={() => setScanning(false)}
          />
        ) : (
          <div className="flex h-28 flex-col items-center justify-center gap-2 rounded-[2px] border border-dashed border-(--border-strong) bg-(--bg-well) px-3 text-center">
            <Camera className="h-5 w-5 text-(--text-muted)" strokeWidth={1.5} />
            <p className="text-(length:--text-xs) text-(--text-muted)">
              Point at the LAN URL or APK Link QR shown inside Tether.exe.
            </p>
          </div>
        )}

        <Button
          variant={scanning ? "surface" : "primary"}
          size="sm"
          className="w-full"
          disabled={!canUseCamera && !scanning}
          onClick={() => {
            setError(null);
            setScanning((prev) => !prev);
          }}
        >
          <Camera className="h-4 w-4" strokeWidth={1.5} />
          {scanning ? "Stop QR Scanner" : "Scan Host QR Code"}
        </Button>

        {error ? (
          <p role="alert" className="text-(length:--text-xs) text-(--accent-coral)">
            {error}
          </p>
        ) : (
          <p className="text-[11px] leading-relaxed text-(--text-muted)">
            First time on HTTPS? Install Tether&apos;s Root CA on Android if the PC page fails TLS.
          </p>
        )}
      </section>
    </div>
  );
}
