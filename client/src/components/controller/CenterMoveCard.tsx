import type { AutoLabelMeta, ControllerProfile } from "@/types/profile";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";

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

/**
 * Quiet watermark kept strictly in the empty center void so it never fights controls.
 * Full readable button manuals live inside the Help/Manual modal.
 */
export function CenterMoveCard({
  profile,
  processName,
  followAuto,
  autoMeta,
  footerHint = "Tap Help for controls",
}: CenterMoveCardProps) {
  const identity = processName ? `${processName} · ${profile.name}` : profile.name;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden px-6"
    >
      <div className="flex flex-col items-center gap-1.5 text-center select-none">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.28em] text-(--text-muted) opacity-45">
          Tether
        </span>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <span className="max-w-[60vw] truncate font-mono text-[10px] text-(--text-muted) opacity-55">
            {identity}
          </span>
          <span className="rounded-full border border-(--border-subtle) bg-(--bg-surface)/60 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-(--text-secondary) opacity-65">
            {followAuto ? autoMeta.sourceLabel : "Manual"}
          </span>
          {autoMeta.contextMode === "menu" ? (
            <span className="rounded-full border border-(--accent-primary)/50 bg-(--accent-primary-soft) px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-(--accent-primary)">
              Menu
            </span>
          ) : null}
        </div>
        <span className="text-[10px] text-(--text-muted) opacity-40">{footerHint}</span>
      </div>
    </div>
  );
}
