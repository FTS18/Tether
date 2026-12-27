import { z } from "zod";
import { requestJson } from "@/lib/apiClient";
import { triggerHaptic } from "@/lib/haptics";

const okSchema = z.object({ ok: z.boolean() });
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function fireKey(key: string) {
  triggerHaptic(6);
  void requestJson("/api/kbm/hotkey", okSchema, {
    method: "POST",
    body: JSON.stringify({ key }),
  }).catch(() => undefined);
}

export function MinecraftHotbarStrip() {
  return (
    <div
      role="group"
      aria-label="Hotbar 1 to 9"
      className="flex flex-wrap items-center justify-center gap-1"
    >
      {SLOTS.map((n) => (
        <button
          key={n}
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            fireKey(`digit_${n}`);
          }}
          className="hw-cap flex h-7 w-7 items-center justify-center rounded-[2px] font-mono text-[11px] font-semibold text-(--text-primary)"
        >
          {n}
        </button>
      ))}
    </div>
  );
}
