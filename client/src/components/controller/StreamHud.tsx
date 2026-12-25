import type { StreamStats } from "@/types/session";

interface StreamHudProps {
  stats: StreamStats | null;
  latencyMs: number | null;
}

export function StreamHud({ stats, latencyMs }: StreamHudProps) {
  if (!stats && latencyMs === null) return null;

  return (
    <div
      aria-label="Stream diagnostics"
      className="pointer-events-none fixed bottom-2 left-1/2 z-30 -translate-x-1/2 rounded-full border border-(--border-subtle) bg-(--bg-well)/80 px-3 py-1 font-mono text-[10px] tracking-wide text-(--text-secondary)"
    >
      {[
        stats ? `${stats.fps.toFixed(0)} fps` : null,
        stats && stats.kbps > 0 ? `${(stats.kbps / 1000).toFixed(1)} Mbps` : null,
        latencyMs !== null ? `${latencyMs} ms` : null,
        stats ? stats.pipeline : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </div>
  );
}
