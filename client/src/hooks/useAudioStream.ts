import { useEffect, useState } from "react";
import { buildWsUrl } from "@/lib/apiClient";

const MAX_AHEAD_SECONDS = 0.22;

export function useAudioStream(enabled: boolean) {
  const [status, setStatus] = useState<"off" | "connecting" | "live" | "error">("off");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setError(null);
      return;
    }

    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setStatus("error");
      setError("Web Audio unavailable on this browser.");
      return;
    }

    setStatus("connecting");
    setError(null);
    let disposed = false;
    let sampleRate = 24000;
    let channels = 2;
    let nextPlayTime = 0;

    const ctx = new AudioCtx();
    void ctx.resume().catch(() => undefined);

    const ws = new WebSocket(buildWsUrl("/ws/audio"));
    ws.binaryType = "arraybuffer";

    ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (disposed) return;
      if (typeof event.data === "string") {
        try {
          const meta = JSON.parse(event.data) as {
            type?: string;
            sampleRate?: number;
            channels?: number;
            message?: string;
          };
          if (meta.type === "audio_init") {
            sampleRate = meta.sampleRate ?? 24000;
            channels = meta.channels ?? 2;
            nextPlayTime = ctx.currentTime + 0.05;
            setStatus("live");
          } else if (meta.type === "audio_error") {
            setStatus("error");
            setError(meta.message ?? "Audio unavailable.");
          }
        } catch {
          // Ignore malformed audio metadata.
        }
        return;
      }

      const pcm = new Int16Array(event.data);
      const frameCount = Math.floor(pcm.length / channels);
      if (frameCount <= 0) return;

      const audioBuffer = ctx.createBuffer(channels, frameCount, sampleRate);
      for (let ch = 0; ch < channels; ch += 1) {
        const channelData = audioBuffer.getChannelData(ch);
        for (let i = 0; i < frameCount; i += 1) {
          channelData[i] = (pcm[i * channels + ch] ?? 0) / 32768;
        }
      }

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);

      const now = ctx.currentTime;
      if (nextPlayTime < now || nextPlayTime - now > MAX_AHEAD_SECONDS) {
        nextPlayTime = now + 0.04;
      }
      src.start(nextPlayTime);
      nextPlayTime += audioBuffer.duration;
    };

    ws.onerror = () => {
      if (!disposed) {
        setStatus("error");
        setError("Audio connection error.");
      }
    };

    ws.onclose = () => {
      if (!disposed) {
        setStatus((prev) => (prev === "error" ? prev : "off"));
      }
    };

    return () => {
      disposed = true;
      ws.close();
      void ctx.close().catch(() => undefined);
    };
  }, [enabled]);

  return { status, error };
}
