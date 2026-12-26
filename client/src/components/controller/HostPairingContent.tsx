import { useCallback, useEffect, useState } from "react";
import { Camera, RotateCw, Wifi } from "lucide-react";
import {
  connectToHost,
  discoverLanHosts,
  getLastHost,
  isBundledLocalOrigin,
  parseHostTarget,
  resolveDiscoveredBase,
} from "@/lib/pairing";
import type { DiscoveredHost } from "@/lib/pairing";
import { QrScannerPanel } from "@/components/controller/QrScannerPanel";
import { Button } from "@/components/ui/Button";

interface HostPairingContentProps {
  autoDiscover?: boolean;
  defaultUrl?: string;
  onPaired?: (apiBase: string) => void;
}

export function HostPairingContent({
  autoDiscover = false,
  defaultUrl,
  onPaired,
}: HostPairingContentProps) {
  const preferHttp = isBundledLocalOrigin();
  const [url, setUrl] = useState(
    () => defaultUrl ?? getLastHost(preferHttp) ?? (preferHttp ? "" : `${window.location.origin}/play`),
  );
  const [lastHost] = useState<string | null>(() => getLastHost(preferHttp));
  const [scanning, setScanning] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredHost[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const canUseCamera =
    typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  const runDiscovery = useCallback(async (quietWhenEmpty = false, retryOnce = false) => {
    setDiscovering(true);
    setError(null);
    setStatusNote(null);
    try {
      let list = await discoverLanHosts(1400);
      if (list.length === 0 && retryOnce) {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        list = await discoverLanHosts(1400);
      }
      setDiscovered(list);
      if (list.length === 0 && !quietWhenEmpty) {
        setStatusNote("No Tether PC answered yet. Open Tether Host on your PC and approve its Wi-Fi prompt.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan Wi-Fi.");
    } finally {
      setDiscovering(false);
    }
  }, []);

  useEffect(() => {
    if (!autoDiscover) return;
    void runDiscovery(true, true);
  }, [autoDiscover, runDiscovery]);

  const handleConnect = (target: string) => {
    setError(null);
    connectToHost(target, onPaired);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseHostTarget(url, preferHttp);
    if (!target) {
      setError("Enter a valid PC IP (e.g. 192.168.1.5), host:port URL, or tether://pair link.");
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
              const target = resolveDiscoveredBase(item, preferHttp);
              const displayPort = preferHttp && item.httpPort ? item.httpPort : item.port;
              const isNoCa = target.startsWith("http://");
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
                    {item.host}:{displayPort}
                    {isNoCa ? " · No CA" : ""}
                  </code>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[2px] border border-(--border-subtle) bg-(--bg-well) px-3 py-3 text-(length:--text-xs) text-(--text-muted)">
            {discovering
              ? "Searching your Wi-Fi for Tether Host..."
              : statusNote ?? "Open Tether Host on your PC and tap Find PCs."}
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
              placeholder={preferHttp ? "192.168.1.5" : "192.168.1.5:8765"}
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
              Point at the APK Link or LAN URL QR shown inside Tether.exe.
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
            {preferHttp
              ? "Connects over LAN HTTP (port 8767) — no Root CA install needed."
              : "Use a private Wi-Fi network or mobile hotspot."}
          </p>
        )}
      </section>
    </div>
  );
}
