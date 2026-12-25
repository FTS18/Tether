import { Eye, MonitorPlay, VideoOff, Volume2 } from "lucide-react";
import { setStreamQuality } from "@/lib/hostApi";
import type { AudioStatus, StreamQualityPreset, StreamStatus } from "@/types/session";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { StatusDot } from "@/components/ui/StatusDot";

const PRESETS: StreamQualityPreset[] = ["720p30", "720p60", "1080p30", "1080p60"];

interface StreamStatusCardProps {
  stream: StreamStatus;
  audio: AudioStatus;
  onError: (msg: string) => void;
}

export function StreamStatusCard({ stream, audio, onError }: StreamStatusCardProps) {
  const tone = !stream.available ? "error" : stream.running ? "live" : "idle";
  const label = !stream.available ? "Unavailable" : stream.running ? "Streaming" : "Standby";

  const activePreset = `${stream.width >= 1900 ? "1080p" : "720p"}${stream.fps >= 50 ? "60" : "30"}`;

  const handlePreset = async (preset: StreamQualityPreset) => {
    try {
      await setStreamQuality(preset);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to switch quality preset.");
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-well) text-(--accent-primary)">
            {stream.available ? (
              <MonitorPlay className="h-4.5 w-4.5" strokeWidth={1.5} />
            ) : (
              <VideoOff className="h-4.5 w-4.5 text-(--accent-coral)" strokeWidth={1.5} />
            )}
          </div>
          <div>
            <h2 className="text-(length:--text-sm) font-semibold text-(--text-primary)">
              Live Stream &amp; Audio
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              Starts lazily when a phone enables Stream or Audio.
            </p>
          </div>
        </div>

        <Badge tone={stream.running ? "success" : stream.available ? "neutral" : "danger"}>
          <StatusDot tone={tone} />
          {label}
        </Badge>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => void handlePreset(preset)}
            className={`rounded-full border px-2.5 py-0.5 font-mono text-(length:--text-xs) ${
              activePreset === preset
                ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                : "border-(--border-subtle) bg-(--bg-well) text-(--text-secondary)"
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 font-mono text-(length:--text-xs)">
        <div className="rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
          <p className="text-(--text-muted)">Pipeline</p>
          <p className="truncate text-(--text-primary)">
            {stream.pipeline ?? (stream.encoders[0] ? `auto (${stream.encoders[0]})` : "none")}
          </p>
        </div>
        <div className="rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
          <p className="text-(--text-muted)">Output</p>
          <p className="text-(--text-primary)">
            {stream.width}w · {stream.actualFps ? stream.actualFps.toFixed(0) : stream.fps} fps
          </p>
        </div>
        <div className="rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
          <p className="text-(--text-muted)">Bitrate</p>
          <p className="text-(--text-primary)">
            {stream.actualKbps
              ? `${(stream.actualKbps / 1000).toFixed(1)} Mbps live`
              : `${(stream.bitrateKbps / 1000).toFixed(1)} Mbps cap`}
          </p>
        </div>
        <div className="rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2">
          <p className="text-(--text-muted)">Viewers / Audio</p>
          <p className="inline-flex items-center gap-2 text-(--text-primary)">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5 text-(--text-secondary)" strokeWidth={1.5} />
              {stream.viewers}
            </span>
            <span className="inline-flex items-center gap-1">
              <Volume2 className="h-3.5 w-3.5 text-(--text-secondary)" strokeWidth={1.5} />
              {audio.available ? audio.listeners : "off"}
            </span>
          </p>
        </div>
      </div>

      {stream.lastError ? (
        <p className="text-(length:--text-xs) text-(--accent-coral)">{stream.lastError}</p>
      ) : null}
    </Card>
  );
}
