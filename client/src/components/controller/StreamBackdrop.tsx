import type { RefObject } from "react";
import type { StreamPlayerState } from "@/types/session";

interface StreamBackdropProps {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  state: StreamPlayerState;
  mjpegUrl: string | null;
}

export function StreamBackdrop({ enabled, videoRef, state, mjpegUrl }: StreamBackdropProps) {
  if (!enabled) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-(--bg-well)"
    >
      {mjpegUrl ? (
        <img src={mjpegUrl} alt="" className="h-full w-full object-contain" />
      ) : (
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="h-full w-full object-contain"
        />
      )}
      <div className="absolute inset-0 bg-(--bg-canvas)/25" />
      {state.kind === "connecting" ? (
        <div className="absolute inset-x-0 top-14 flex justify-center">
          <span className="rounded-full border border-(--border-strong) bg-(--bg-surface)/90 px-3 py-1 font-mono text-(length:--text-xs) text-(--text-secondary)">
            Starting {state.transport.toUpperCase()} stream...
          </span>
        </div>
      ) : null}
      {state.kind === "error" ? (
        <div className="absolute inset-x-0 top-14 flex justify-center">
          <span className="rounded-full border border-(--accent-coral)/40 bg-(--accent-coral-soft) px-3 py-1 font-mono text-(length:--text-xs) text-(--accent-coral)">
            {state.message}
          </span>
        </div>
      ) : null}
    </div>
  );
}
