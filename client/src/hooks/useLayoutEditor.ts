import { useCallback, useState } from "react";
import { readStorage, writeStorage } from "@/lib/storage";

export type LayoutZoneId =
  | "leftTriggers"
  | "rightTriggers"
  | "leftStick"
  | "dpad"
  | "rightStick"
  | "actions";

export interface ZoneTransform {
  dx: number;
  dy: number;
  scale: number;
}

export type LayoutMap = Record<LayoutZoneId, ZoneTransform>;

const DEFAULT_ZONE: ZoneTransform = { dx: 0, dy: 0, scale: 1 };

export const DEFAULT_LAYOUT_MAP: LayoutMap = {
  leftTriggers: { ...DEFAULT_ZONE },
  rightTriggers: { ...DEFAULT_ZONE },
  leftStick: { ...DEFAULT_ZONE },
  dpad: { ...DEFAULT_ZONE },
  rightStick: { ...DEFAULT_ZONE },
  actions: { ...DEFAULT_ZONE },
};

function storageKey(profileId: string): string {
  return `tether.layout.${profileId}`;
}

function loadLayout(profileId: string): LayoutMap {
  const raw = readStorage(storageKey(profileId));
  if (!raw) return DEFAULT_LAYOUT_MAP;
  try {
    const parsed = JSON.parse(raw) as Partial<LayoutMap>;
    return {
      leftTriggers: { ...DEFAULT_ZONE, ...parsed.leftTriggers },
      rightTriggers: { ...DEFAULT_ZONE, ...parsed.rightTriggers },
      leftStick: { ...DEFAULT_ZONE, ...parsed.leftStick },
      dpad: { ...DEFAULT_ZONE, ...parsed.dpad },
      rightStick: { ...DEFAULT_ZONE, ...parsed.rightStick },
      actions: { ...DEFAULT_ZONE, ...parsed.actions },
    };
  } catch {
    return DEFAULT_LAYOUT_MAP;
  }
}

export function useLayoutEditor(profileId: string) {
  const [layoutsByProfile, setLayoutsByProfile] = useState<Record<string, LayoutMap>>({});
  const [editing, setEditing] = useState(false);

  const layout: LayoutMap = layoutsByProfile[profileId] ?? loadLayout(profileId);

  const updateZone = useCallback(
    (zone: LayoutZoneId, patch: Partial<ZoneTransform>) => {
      setLayoutsByProfile((prev) => {
        const current = prev[profileId] ?? loadLayout(profileId);
        const existing = current[zone];
        const nextZone: ZoneTransform = {
          dx: Math.max(-180, Math.min(180, patch.dx ?? existing.dx)),
          dy: Math.max(-140, Math.min(140, patch.dy ?? existing.dy)),
          scale: Math.max(0.75, Math.min(1.35, patch.scale ?? existing.scale)),
        };
        const updated = { ...current, [zone]: nextZone };
        writeStorage(storageKey(profileId), JSON.stringify(updated));
        return { ...prev, [profileId]: updated };
      });
    },
    [profileId],
  );

  const resetLayout = useCallback(() => {
    writeStorage(storageKey(profileId), JSON.stringify(DEFAULT_LAYOUT_MAP));
    setLayoutsByProfile((prev) => ({ ...prev, [profileId]: DEFAULT_LAYOUT_MAP }));
  }, [profileId]);

  return { layout, editing, setEditing, updateZone, resetLayout };
}
