import type { AutoLabelMeta, ControllerProfile } from "@/types/profile";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";
import { buildMoveCardEntries } from "@/lib/directionalHints";

interface CenterMoveCardProps {
  profile: ControllerProfile;
  processName: string;
  followAuto: boolean;
  autoMeta: AutoLabelMeta;
  promptTheme: PromptTheme;
  hints: ControllerProfile["buttonHints"];
  tips: string[];
  showHints: boolean;
  footerHint?: string;
}

export function CenterMoveCard({
  profile,
  processName,
  followAuto,
  autoMeta,
  promptTheme,
  hints,
  tips,
  showHints,
  footerHint = "Tap Stream for host preview",
}: CenterMoveCardProps) {
  const entries = showHints ? buildMoveCardEntries(tips, hints, profile.buttonLabels, 10) : [];
  const identity = processName
    ? `${processName} · ${profile.name}`
    : profile.name;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden px-4"
    >
      <div
        style={{
          backgroundImage:
            "radial-gradient(oklch(95% 0.005 255 / 0.045) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
        className="absolute inset-0"
      />
      <div className="relative flex w-full max-w-xl flex-col items-center gap-2.5 text-center">
        <div className="flex flex-col items-center gap-1 opacity-50">
          <span
            className={`font-semibold uppercase text-(--text-secondary) ${
              promptTheme === "pixel"
                ? "pixel-crisp text-[16px] tracking-widest"
                : "font-mono text-(length:--text-xs) tracking-[0.28em]"
            }`}
          >
            Tether
          </span>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="max-w-md wrap-break-word text-(length:--text-xs) text-(--text-muted)">
              {identity}
            </span>
            <span className="rounded-full border border-(--border-subtle) bg-(--bg-surface) px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-(--text-secondary)">
              {followAuto ? autoMeta.sourceLabel : "Manual"}
            </span>
            {autoMeta.contextMode === "menu" ? (
              <span className="rounded-full border border-(--accent-primary)/50 bg-(--accent-primary-soft) px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-(--accent-primary)">
                Menu Mode
              </span>
            ) : null}
          </div>
        </div>

        {entries.length > 0 ? (
          <div className="hidden w-full grid-cols-1 gap-x-4 gap-y-1.5 rounded-(--radius-control) border border-(--border-subtle) bg-(--bg-surface)/45 px-4 py-3 text-left opacity-70 sm:grid-cols-2 [@media(min-height:520px)]:grid">
            {entries.map((entry) => (
              <div
                key={`${entry.keys}-${entry.action}`}
                className="flex min-w-0 items-baseline gap-2 [&:nth-child(n+7)]:hidden sm:[&:nth-child(n+7)]:flex"
              >
                <span className="shrink-0 rounded-md border border-(--border-subtle) bg-(--bg-well)/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-(--text-secondary)">
                  {entry.keys}
                </span>
                <span className="min-w-0 truncate text-[11px] text-(--text-muted)">
                  {entry.action}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <span className="text-[10px] text-(--text-muted) opacity-45">
          {footerHint}
        </span>
      </div>
    </div>
  );
}
