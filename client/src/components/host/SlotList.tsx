import { ArrowLeftRight, Gamepad2, Shield, Trash2 } from "lucide-react";
import type { ControllerType } from "@/types/controller";
import type { ControllerProfile } from "@/types/profile";
import type { SlotSnapshot } from "@/types/session";
import {
  releasePlayerSlot,
  setReserveP1,
  swapPlayerSlots,
  updateSlotConfig,
} from "@/lib/hostApi";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusDot } from "@/components/ui/StatusDot";

const COLOR_SWATCHES = ["#141414", "#525252", "#8f8f8f", "#f2f2f2"];

interface SlotListProps {
  slots: SlotSnapshot[];
  profiles: ControllerProfile[];
  onError: (msg: string) => void;
}

export function SlotList({ slots, profiles, onError }: SlotListProps) {
  const isReserved = Boolean(slots[0]?.reserved);

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Slot update failed.");
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
            Controller Seats
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Assign Xbox 360 or DS4, customize player color, or reserve Slot 1 for Keyboard P1.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={isReserved ? "primary" : "ghost"}
            size="sm"
            title="Leave OFF when mapping 2 keyboards to P1 and P2 so all 4 XInput slots stay available"
            onClick={() => void run(() => setReserveP1(!isReserved))}
          >
            <Shield className="h-3.5 w-3.5" strokeWidth={1.5} />
            {isReserved ? "P1 Reserved" : "Force Phone P2"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void run(() => swapPlayerSlots(1, 2))}
            aria-label="Swap P1 and P2"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            Swap P1 / P2
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {slots.map((slot) => {
          const dotTone =
            slot.status === "connected"
              ? "live"
              : slot.status === "reconnecting"
                ? "warn"
                : "idle";
          return (
            <div
              key={slot.slot}
              className="flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-[2px] border border-(--border-subtle) bg-(--bg-well) p-3.5"
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-(--border-strong) bg-(--bg-elevated) font-mono text-(length:--text-sm) font-semibold text-(--text-primary)"
                  >
                    P{slot.slot}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-(length:--text-sm) font-medium text-(--text-primary)">
                      {slot.client_label ?? "Empty Slot"}
                    </p>
                    <div className="flex items-center gap-1.5 text-(length:--text-xs) text-(--text-muted)">
                      <StatusDot tone={dotTone} />
                      <span className="capitalize">{slot.reserved ? "Reserved" : slot.status}</span>
                    </div>
                  </div>
                </div>

                {slot.status !== "empty" && !slot.reserved ? (
                  <Button
                    variant="danger"
                    size="sm"
                    className="shrink-0"
                    onClick={() => void run(() => releasePlayerSlot(slot.slot))}
                    aria-label={`Release Player ${slot.slot}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                ) : (
                  <Gamepad2 className="h-4 w-4 shrink-0 text-(--text-muted)" strokeWidth={1.5} />
                )}
              </div>

              {slot.status !== "empty" && !slot.reserved ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label={`Player ${slot.slot} controller type`}
                      value={slot.controller_type}
                      onChange={(e) =>
                        void run(() =>
                          updateSlotConfig(slot.slot, {
                            controllerType: e.target.value as ControllerType,
                            followAuto: false,
                          }),
                        )
                      }
                      className="rounded-[2px] border border-(--border-strong) bg-(--bg-surface) px-2.5 py-1 text-(length:--text-xs) text-(--text-primary)"
                    >
                      <option value="xbox360">Xbox 360</option>
                      <option value="ds4">DualShock 4</option>
                      <option value="kbm">KB + Mouse</option>
                    </select>

                    <select
                      aria-label={`Player ${slot.slot} layout profile`}
                      value={slot.profile_id}
                      onChange={(e) =>
                        void run(() =>
                          updateSlotConfig(slot.slot, {
                            profileId: e.target.value,
                            followAuto: false,
                          }),
                        )
                      }
                      className="min-w-0 flex-1 rounded-[2px] border border-(--border-strong) bg-(--bg-surface) px-2.5 py-1 text-(length:--text-xs) text-(--text-primary)"
                    >
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-h-6 flex-wrap items-center gap-1">
                      {slot.active_buttons.length > 0 ? (
                        slot.active_buttons.map((btn) => (
                          <Badge key={btn} tone="accent" className="font-mono uppercase">
                            {btn}
                          </Badge>
                        ))
                      ) : (
                        <span className="font-mono text-(length:--text-xs) text-(--text-muted)">
                          Idle input
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          aria-label={`Set Player ${slot.slot} color`}
                          onClick={() => void run(() => updateSlotConfig(slot.slot, { color: swatch }))}
                          style={{ backgroundColor: swatch }}
                          className={`h-4 w-4 rounded-[2px] border ${
                            slot.color === swatch ? "border-(--text-primary)" : "border-transparent opacity-60"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
