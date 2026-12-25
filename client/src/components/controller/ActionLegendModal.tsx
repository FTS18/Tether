import { X } from "lucide-react";
import type { ActiveGameInfo, ControllerType } from "@/types/controller";
import type { ButtonHints, ControllerProfile } from "@/types/profile";
import { PromptGlyph } from "@/components/controller/PromptGlyphPack";
import type { PromptActionId, PromptTheme } from "@/components/controller/PromptGlyphPack";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

interface ActionLegendModalProps {
  profile: ControllerProfile;
  controllerType: ControllerType;
  promptTheme: PromptTheme;
  hints: ButtonHints;
  tips: string[];
  activeGame: ActiveGameInfo;
  onClose: () => void;
}

export function ActionLegendModal({
  profile,
  controllerType,
  promptTheme,
  hints,
  tips,
  activeGame,
  onClose,
}: ActionLegendModalProps) {
  const labels = profile.buttonLabels;
  const allRows: Array<{ key: PromptActionId; btn: string; desc: string }> = [
    { key: "south", btn: labels.south, desc: hints.south },
    { key: "east", btn: labels.east, desc: hints.east },
    { key: "west", btn: labels.west, desc: hints.west },
    { key: "north", btn: labels.north, desc: hints.north },
    { key: "lb", btn: labels.lb, desc: hints.lb },
    { key: "rb", btn: labels.rb, desc: hints.rb },
    { key: "lt", btn: labels.lt, desc: hints.lt },
    { key: "rt", btn: labels.rt, desc: hints.rt },
    { key: "leftStick", btn: "LS", desc: hints.leftStick },
    { key: "ls", btn: labels.ls, desc: hints.ls },
    { key: "rightStick", btn: "RS", desc: hints.rightStick },
    { key: "rs", btn: labels.rs, desc: hints.rs },
    { key: "dpad", btn: "D-Pad", desc: hints.dpad },
    { key: "back", btn: labels.back, desc: hints.back },
    { key: "start", btn: labels.start, desc: hints.start },
    { key: "guide", btn: labels.guide, desc: hints.guide },
  ];
  const rows = allRows.filter((row) => row.desc.trim().length > 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Button control guide"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--bg-well)/80 p-3 sm:p-5"
    >
      <div className="hw-card flex max-h-[90dvh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-(--radius-card) p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              className={`font-semibold text-(--text-primary) ${
                promptTheme === "pixel" ? "pixel-crisp text-[16px]" : "text-(length:--text-base)"
              }`}
            >
              {activeGame.windowTitle || profile.name}
            </h2>
            <p className="text-(length:--text-xs) text-(--text-secondary)">
              {profile.name} · {promptTheme} prompt icons
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close control guide"
            className="rounded-full p-1 text-(--text-muted) hover:bg-(--bg-elevated) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-2 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2"
            >
              <Badge tone="accent" className="shrink-0 font-mono">
                <PromptGlyph
                  action={row.key}
                  controllerType={controllerType}
                  theme={promptTheme}
                  label={row.btn}
                />
              </Badge>
              <span className="truncate text-right text-(length:--text-xs) text-(--text-primary)">
                {row.desc}
              </span>
            </div>
          ))}
        </div>

        {tips.length > 0 ? (
          <div className="space-y-1.5 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) p-3">
            <p className="font-mono text-(length:--text-xs) uppercase tracking-wider text-(--text-muted)">
              Combos &amp; Tips
            </p>
            <ul className="grid gap-1 text-(length:--text-xs) text-(--text-secondary) sm:grid-cols-2">
              {tips.map((tip) => (
                <li key={tip} className="text-(--text-primary)">
                  • {tip}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <Button variant="surface" size="sm" onClick={onClose} className="w-full">
          Done
        </Button>
      </div>
    </div>
  );
}
