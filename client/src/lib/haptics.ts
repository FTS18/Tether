export function triggerHaptic(durationMs = 10): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(durationMs);
  } catch {
    // Some mobile browsers ignore vibration outside active user gestures.
  }
}

export function triggerRumble(large: number, small: number): void {
  const intensity = Math.max(large, small * 0.75);
  if (intensity < 0.08) {
    return;
  }
  const durationMs = Math.min(110, Math.round(22 + intensity * 78));
  triggerHaptic(durationMs);
}
