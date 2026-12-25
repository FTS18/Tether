import { useEffect, useRef, useState } from "react";
import { Camera, Wifi, X } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface HostSwitcherModalProps {
  onClose: () => void;
}

interface DiscoveredHost {
  name: string;
  host: string;
  port: number;
  scheme: string;
  version?: string;
  pinRequired?: boolean;
}

interface DiscoveryPluginWindow extends Window {
  Capacitor?: {
    Plugins?: {
      TetherDiscovery?: {
        discoverHosts: (opts?: { timeoutMs?: number }) => Promise<{ hosts?: DiscoveredHost[] }>;
      };
    };
  };
}

interface BarcodeDetectorLike {
  detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeWindow extends Window {
  BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
}

export function HostSwitcherModal({ onClose }: HostSwitcherModalProps) {
  const [url, setUrl] = useState(() => window.location.origin + "/play");
  const [scanning, setScanning] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredHost[]>([]);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const runDiscovery = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const plugin = (window as DiscoveryPluginWindow).Capacitor?.Plugins?.TetherDiscovery;
      if (plugin?.discoverHosts) {
        const res = await plugin.discoverHosts({ timeoutMs: 1200 });
        const list = Array.isArray(res.hosts) ? res.hosts : [];
        setDiscovered(list);
        if (list.length === 0) {
          setError("No Tether host answered on Wi-Fi yet.");
        }
        return;
      }
      const resp = await fetch("/api/discovery/hosts");
      if (!resp.ok) throw new Error("Discovery unavailable in browser.");
      const data = (await resp.json()) as { hosts?: DiscoveredHost[] };
      setDiscovered(Array.isArray(data.hosts) ? data.hosts : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan Wi-Fi.");
    } finally {
      setDiscovering(false);
    }
  };

  const canScan =
    typeof window !== "undefined" &&
    "BarcodeDetector" in window &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    if (!scanning) return;
    let disposed = false;
    let stream: MediaStream | null = null;
    let timer: number | null = null;

    const start = async () => {
      try {
        const Detector = (window as BarcodeWindow).BarcodeDetector;
        if (!Detector) return;
        const detector = new Detector({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        timer = window.setInterval(() => {
          if (!video || video.readyState < 2) return;
          void detector.detect(video).then((codes) => {
            const found = codes[0]?.rawValue;
            if (found) {
              if (/^tether:\/\/pair/i.test(found)) {
                const parsed = new URL(found);
                const h = parsed.searchParams.get("host");
                const p = parsed.searchParams.get("port") || "8765";
                const s = parsed.searchParams.get("scheme") === "http" ? "http" : "https";
                if (h) window.location.href = `${s}://${h}:${p}/play`;
              } else if (/^https?:\/\//i.test(found)) {
                window.location.href = found;
              }
            }
          });
        }, 400);
      } catch {
        setError("Camera access unavailable. Enter host URL manually.");
        setScanning(false);
      }
    };

    void start();
    return () => {
      disposed = true;
      if (timer !== null) window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scanning]);

  const handleGo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = url.trim();
    if (!/^https?:\/\//i.test(cleaned)) {
      setError("URL must start with http:// or https://");
      return;
    }
    window.location.href = cleaned;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Switch host server"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/80 p-4"
    >
      <div className="hw-card w-full max-w-sm space-y-4 rounded-(--radius-card) p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Switch Host PC
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Change Wi-Fi IP or scan a Host QR code without reinstalling the APK.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close host switcher"
            className="rounded-full p-1 text-(--text-muted) hover:bg-(--bg-elevated)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleGo} className="space-y-3">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://192.168.1.5:8765/play"
            aria-label="Host server URL"
            className="w-full rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-xs) text-(--text-primary)"
          />
          <Button type="submit" variant="primary" size="sm" className="w-full">
            Connect to Host
          </Button>
        </form>

        <div className="space-y-2">
          <Button
            variant="surface"
            size="sm"
            className="w-full"
            disabled={discovering}
            onClick={() => void runDiscovery()}
          >
            <Wifi className="h-4 w-4" strokeWidth={1.5} />
            {discovering ? "Scanning Wi-Fi..." : "Find Host PCs on Wi-Fi"}
          </Button>
          {discovered.length > 0 ? (
            <div className="space-y-1.5">
              {discovered.map((item) => {
                const target = `${item.scheme}://${item.host}:${item.port}/play`;
                return (
                  <button
                    key={target}
                    type="button"
                    onClick={() => {
                      window.location.href = target;
                    }}
                    className="flex w-full items-center justify-between rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 text-left text-(length:--text-xs) hover:border-(--accent-primary)"
                  >
                    <span className="font-medium text-(--text-primary)">{item.name}</span>
                    <code className="font-mono text-[11px] text-(--text-secondary)">
                      {item.host}:{item.port}
                    </code>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {canScan ? (
          <div className="space-y-2">
            {scanning ? (
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-44 w-full rounded-[12px] border border-(--border-subtle) bg-(--bg-well) object-cover"
              />
            ) : null}
            <Button
              variant="surface"
              size="sm"
              className="w-full"
              onClick={() => setScanning((prev) => !prev)}
            >
              <Camera className="h-4 w-4" strokeWidth={1.5} />
              {scanning ? "Stop QR Scanner" : "Scan Host QR Code"}
            </Button>
          </div>
        ) : null}

        {error ? <p className="text-(length:--text-xs) text-(--accent-coral)">{error}</p> : null}
      </div>
    </div>
  );
}
