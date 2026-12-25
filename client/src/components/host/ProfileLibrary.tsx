import { useState } from "react";
import { Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import type { ControllerType } from "@/types/controller";
import { EMPTY_BUTTON_HINTS } from "@/types/profile";
import type { ButtonHints, ControllerProfile, GameBinding } from "@/types/profile";
import { createGameBinding, deleteGameBinding } from "@/lib/hostApi";
import { BindingHintsEditor } from "@/components/host/BindingHintsEditor";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

interface ProfileLibraryProps {
  profiles: ControllerProfile[];
  bindings: GameBinding[];
  suggestedProcess: string;
  onError: (msg: string) => void;
}

export function ProfileLibrary({
  profiles,
  bindings,
  suggestedProcess,
  onError,
}: ProfileLibraryProps) {
  const [pattern, setPattern] = useState("");
  const [profileId, setProfileId] = useState("wrestling-brawler");
  const [controllerType, setControllerType] = useState<ControllerType>("xbox360");
  const [showHintsEditor, setShowHintsEditor] = useState(false);
  const [hints, setHints] = useState<ButtonHints>(EMPTY_BUTTON_HINTS);
  const [tipsText, setTipsText] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pattern.trim();
    if (cleaned.length < 2) return;
    setSaving(true);
    const hasCustomHints = Object.values(hints).some((val) => val.trim().length > 0);
    const parsedTips = tipsText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(0, 10);

    try {
      await createGameBinding({
        pattern: cleaned,
        profileId,
        controllerType,
        label: cleaned,
        buttonHints: hasCustomHints ? hints : null,
        tips: parsedTips.length > 0 ? parsedTips : null,
      });
      setPattern("");
      setHints(EMPTY_BUTTON_HINTS);
      setTipsText("");
      setShowHintsEditor(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save binding.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGameBinding(id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not delete binding.");
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Auto-Match Game Rules
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Map any executable or window title keyword to a layout, device type, and custom hints.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowHintsEditor((prev) => !prev)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
          {showHintsEditor ? "Hide Labels" : "Customize Labels"}
        </Button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder={suggestedProcess || "e.g. WWE2K25_x64.exe"}
            aria-label="Process or window title pattern"
            className="rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-xs) text-(--text-primary) placeholder:text-(--text-muted) sm:col-span-5"
          />
          <select
            aria-label="Profile for rule"
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
            className="rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 text-(length:--text-xs) text-(--text-primary) sm:col-span-3"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Controller type for rule"
            value={controllerType}
            onChange={(e) => setControllerType(e.target.value as ControllerType)}
            className="rounded-[10px] border border-(--border-strong) bg-(--bg-well) px-3 py-2 text-(length:--text-xs) text-(--text-primary) sm:col-span-2"
          >
            <option value="xbox360">Xbox 360</option>
            <option value="ds4">DS4</option>
          </select>
          <Button type="submit" variant="primary" size="sm" disabled={saving} className="sm:col-span-2">
            <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            Bind
          </Button>
        </div>

        {showHintsEditor ? (
          <BindingHintsEditor
            hints={hints}
            tipsText={tipsText}
            onChangeHint={(key, value) => setHints((prev) => ({ ...prev, [key]: value }))}
            onChangeTips={setTipsText}
          />
        ) : null}
      </form>

      {bindings.length > 0 ? (
        <ul className="space-y-2">
          {bindings.map((binding) => (
            <li
              key={binding.id}
              className="flex items-center justify-between gap-2 rounded-[12px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <code className="truncate font-mono text-(length:--text-xs) text-(--text-primary)">
                  {binding.pattern}
                </code>
                <Badge tone="neutral">{binding.profileId}</Badge>
                {binding.controllerType ? (
                  <Badge tone="accent">
                    {binding.controllerType === "xbox360" ? "Xbox 360" : "DS4"}
                  </Badge>
                ) : null}
                {binding.buttonHints ? <Badge tone="success">Custom Hints</Badge> : null}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleDelete(binding.id)}
                aria-label={`Delete rule ${binding.pattern}`}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-wrap gap-2">
          {profiles.map((preset) => (
            <div
              key={preset.id}
              className="flex items-center gap-2 rounded-full border border-(--border-subtle) bg-(--bg-well) px-3 py-1.5 text-(length:--text-xs) text-(--text-secondary)"
            >
              <span className="font-medium text-(--text-primary)">{preset.name}</span>
              <span className="font-mono text-(--text-muted)">
                {preset.controllerType === "xbox360" ? "XInput" : "DS4"}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
