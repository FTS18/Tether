export type MouseButtonName = "left" | "right" | "middle";

export type TrackpadHotkey =
  | "esc"
  | "enter"
  | "space"
  | "tab"
  | "backspace"
  | "alt_tab"
  | "alt_shift_tab"
  | "win"
  | "search"
  | "task_view"
  | "show_desktop"
  | "desktop_left"
  | "desktop_right"
  | "vol_mute"
  | "vol_down"
  | "vol_up";

export type TrackpadCommand =
  | { type: "move"; dx: number; dy: number }
  | { type: "down"; button: MouseButtonName }
  | { type: "up"; button: MouseButtonName }
  | { type: "click"; button: MouseButtonName }
  | { type: "scroll"; delta: number; deltaX?: number }
  | { type: "zoom"; delta: number }
  | { type: "hotkey"; key: TrackpadHotkey };

export interface PointerPoint {
  x: number;
  y: number;
}

export function pointerDistance(a: PointerPoint, b: PointerPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointerCentroid(points: PointerPoint[]): PointerPoint {
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

export function computePointerStep(
  rawDx: number,
  rawDy: number,
  sensitivity: number,
  remainder: PointerPoint,
): { dx: number; dy: number; remainder: PointerPoint } {
  const speed = Math.hypot(rawDx, rawDy);
  const accel = speed > 14 ? 1 + Math.min(0.85, (speed - 14) / 26) : 1;
  const nextX = remainder.x + rawDx * sensitivity * accel;
  const nextY = remainder.y + rawDy * sensitivity * accel;
  const dx = Math.trunc(nextX);
  const dy = Math.trunc(nextY);
  return { dx, dy, remainder: { x: nextX - dx, y: nextY - dy } };
}
