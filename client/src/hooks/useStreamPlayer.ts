import { useEffect, useRef, useState } from "react";
import { buildHttpUrl, buildWsUrl } from "@/lib/apiClient";
import type { StreamPlayerState, StreamStats, StreamTransport } from "@/types/session";

const MAX_QUEUE_CHUNKS = 32;
const MAX_BUFFER_SECONDS = 8;
const MAX_LATENCY_SECONDS = 0.45;

interface ManagedMediaSourceWindow extends Window {
  ManagedMediaSource?: typeof MediaSource;
}

function resolveMediaSourceCtor(): typeof MediaSource | null {
  if (typeof window === "undefined") return null;
  const win = window as ManagedMediaSourceWindow;
  if (typeof MediaSource !== "undefined") return MediaSource;
  if (typeof win.ManagedMediaSource !== "undefined") return win.ManagedMediaSource;
  return null;
}

export function supportsFmp4Mse(): boolean {
  const ctor = resolveMediaSourceCtor();
  if (!ctor || typeof ctor.isTypeSupported !== "function") return false;
  return (
    ctor.isTypeSupported('video/mp4; codecs="avc1.42c01f"') ||
    ctor.isTypeSupported('video/mp4; codecs="avc1.42e01f"')
  );
}

export function useStreamPlayer(enabled: boolean, preferredTransport: StreamTransport | "auto") {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<StreamPlayerState>({ kind: "off" });
  const [stats, setStats] = useState<StreamStats | null>(null);
  const [fallbackToMjpeg, setFallbackToMjpeg] = useState(false);
  const [sessionEpoch, setSessionEpoch] = useState(0);

  const effectiveTransport: StreamTransport =
    preferredTransport === "mjpeg" || fallbackToMjpeg || !supportsFmp4Mse()
      ? "mjpeg"
      : "fmp4";

  useEffect(() => {
    if (!enabled) {
      setFallbackToMjpeg(false);
      setStats(null);
      setState({ kind: "off" });
      return;
    }

    if (effectiveTransport === "mjpeg") {
      setStats({ fps: 15, kbps: 0, pipeline: "ddagrab+mjpeg" });
      setState({ kind: "playing", transport: "mjpeg", pipeline: "ddagrab+mjpeg" });
      return;
    }

    const video = videoRef.current;
    const MediaSourceCtor = resolveMediaSourceCtor();
    if (!video || !MediaSourceCtor) {
      setFallbackToMjpeg(true);
      return;
    }

    setState({ kind: "connecting", transport: "fmp4" });

    let disposed = false;
    let ws: WebSocket | null = null;
    let mediaSource: MediaSource | null = new MediaSourceCtor();
    let sourceBuffer: SourceBuffer | null = null;
    let objectUrl: string | null = null;
    let pendingMime: string | null = null;
    let initializedOnce = false;
    const queue: ArrayBuffer[] = [];

    const appendNext = () => {
      if (!sourceBuffer || sourceBuffer.updating || queue.length === 0 || disposed) return;
      const next = queue.shift();
      if (!next) return;
      try {
        sourceBuffer.appendBuffer(next);
      } catch {
        setFallbackToMjpeg(true);
      }
    };

    const trimAndCatchUp = () => {
      if (!sourceBuffer || sourceBuffer.updating || !video.buffered.length) return;
      const end = video.buffered.end(video.buffered.length - 1);
      const start = video.buffered.start(0);
      if (end - video.currentTime > MAX_LATENCY_SECONDS) {
        video.currentTime = Math.max(start, end - 0.08);
      }
      if (end - start > MAX_BUFFER_SECONDS) {
        try {
          sourceBuffer.remove(start, end - 2.0);
        } catch {
          // Ignore remove collisions during rapid source updates.
        }
      }
    };

    const initSourceBuffer = (mime: string) => {
      if (!mediaSource || mediaSource.readyState !== "open" || sourceBuffer) return;
      const chosen = MediaSourceCtor.isTypeSupported(mime)
        ? mime
        : MediaSourceCtor.isTypeSupported('video/mp4; codecs="avc1.42c01f"')
          ? 'video/mp4; codecs="avc1.42c01f"'
          : 'video/mp4; codecs="avc1.42e01f"';
      try {
        const sb = mediaSource.addSourceBuffer(chosen);
        sb.mode = "segments";
        sb.addEventListener("updateend", () => {
          trimAndCatchUp();
          appendNext();
        });
        sourceBuffer = sb;
        appendNext();
      } catch {
        setFallbackToMjpeg(true);
      }
    };

    const handleSourceOpen = () => {
      if (pendingMime) initSourceBuffer(pendingMime);
      if (ws) return;
      ws = new WebSocket(buildWsUrl("/ws/stream"));
      ws.binaryType = "arraybuffer";

      ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        if (disposed) return;
        if (typeof event.data === "string") {
          try {
            const meta = JSON.parse(event.data) as {
              type?: string;
              mime?: string;
              pipeline?: string;
              fps?: number;
              kbps?: number;
              message?: string;
            };
            if (meta.type === "stream_init" && meta.mime) {
              if (initializedOnce) {
                // Quality preset changed on host; rebuild MediaSource cleanly.
                setSessionEpoch((n) => n + 1);
                return;
              }
              initializedOnce = true;
              pendingMime = meta.mime;
              initSourceBuffer(meta.mime);
              setState({ kind: "playing", transport: "fmp4", pipeline: meta.pipeline ?? "fmp4" });
              void video.play().catch(() => undefined);
            } else if (meta.type === "stream_stats") {
              setStats({
                fps: meta.fps ?? 0,
                kbps: meta.kbps ?? 0,
                pipeline: meta.pipeline ?? "fmp4",
              });
            } else if (meta.type === "stream_error") {
              setState({ kind: "error", message: meta.message ?? "Stream error." });
            }
          } catch {
            // Ignore malformed JSON control frames.
          }
          return;
        }

        if (queue.length >= MAX_QUEUE_CHUNKS) {
          queue.shift();
        }
        queue.push(event.data);
        appendNext();
      };

      ws.onerror = () => {
        if (!disposed) setFallbackToMjpeg(true);
      };

      ws.onclose = () => {
        if (!disposed && !fallbackToMjpeg) {
          setState({ kind: "error", message: "Stream disconnected." });
        }
      };
    };

    objectUrl = URL.createObjectURL(mediaSource);
    video.src = objectUrl;
    mediaSource.addEventListener("sourceopen", handleSourceOpen);

    return () => {
      disposed = true;
      mediaSource?.removeEventListener("sourceopen", handleSourceOpen);
      ws?.close();
      if (mediaSource?.readyState === "open" && sourceBuffer) {
        try {
          mediaSource.removeSourceBuffer(sourceBuffer);
        } catch {
          // Ignore teardown errors if browser already detached the buffer.
        }
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      video.removeAttribute("src");
      video.load();
      mediaSource = null;
      sourceBuffer = null;
    };
  }, [enabled, effectiveTransport, fallbackToMjpeg, sessionEpoch]);

  return {
    videoRef,
    state,
    stats,
    effectiveTransport,
    mjpegUrl: enabled && effectiveTransport === "mjpeg" ? buildHttpUrl("/api/stream/mjpeg") : null,
  };
}
