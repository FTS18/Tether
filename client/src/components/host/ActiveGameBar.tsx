import { AppWindow, Sparkles } from "lucide-react";
import type { ControllerType } from "@/types/controller";
import type { ControllerProfile, ResolvedProfile } from "@/types/profile";
import { setActiveProfileOverride } from "@/lib/hostApi";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

interface ActiveGameBarProps {
  active: ResolvedProfile;
  profiles: ControllerProfile[];
  onError: (msg: string) => void;
}

export function ActiveGameBar({ active, profiles, onError }: ActiveGameBarProps) {
  const apply = async (payload: {
    autoMode: boolean;
    profileId?: string;
    controllerType?: ControllerType;
  }) => {
    try {
      await setActiveProfileOverride(payload);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update active profile.");
    }
  };

  return (
    <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[2px] border border-(--border-subtle) bg-(--bg-well) text-(--accent-primary)">
          <AppWindow className="h-5 w-5" strokeWidth={1.5} />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-mono text-(length:--text-sm) font-semibold text-(--text-primary)">
              {active.processName || "Desktop Idle"}
            </span>
            <Badge tone={active.autoMode ? "success" : "accent"}>
              <Sparkles className="h-3 w-3" strokeWidth={1.5} />
              {active.autoMode ? "Auto" : "Manual"}
            </Badge>
            <Badge tone="neutral">
              {active.controllerType === "xbox360"
                ? "Xbox 360"
                : active.controllerType === "ds4"
                  ? "DualShock 4"
                  : "KB + Mouse"}
            </Badge>
          </div>
          <p className="truncate text-(length:--text-xs) text-(--text-secondary)">
            {active.windowTitle || "Focus any game window to auto-select its layout."}
            {active.matchedBy ? ` · Matched ${active.matchedBy}` : ""}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={active.autoMode ? "primary" : "ghost"}
          onClick={() => void apply({ autoMode: true })}
        >
          Auto
        </Button>
        <select
          aria-label="Active profile override"
          value={active.profile.id}
          onChange={(e) => {
            const selected = profiles.find((p) => p.id === e.target.value);
            void apply({
              autoMode: false,
              profileId: e.target.value,
              controllerType: selected?.controllerType,
            });
          }}
          className="rounded-[2px] border border-(--border-strong) bg-(--bg-well) px-3 py-1.5 text-(length:--text-xs) text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
        >
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      </div>
    </Card>
  );
}
