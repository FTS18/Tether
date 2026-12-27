export type AppOrientationMode = "portrait" | "landscape" | "auto";

interface OrientationPluginWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      TetherOrientation?: {
        setMode: (opts: { mode: AppOrientationMode }) => Promise<void>;
      };
    };
  };
}

export function setAppOrientation(mode: AppOrientationMode): void {
  if (typeof window === "undefined") return;
  const cap = (window as OrientationPluginWindow).Capacitor;
  const native = cap?.Plugins?.TetherOrientation;
  if (native?.setMode) {
    void native.setMode({ mode }).catch(() => undefined);
    return;
  }
  if (!cap?.isNativePlatform?.()) return;
  const orientation = window.screen?.orientation as
    | (ScreenOrientation & { lock?: (next: string) => Promise<void>; unlock?: () => void })
    | undefined;
  if (!orientation) return;
  if (mode === "auto") {
    try {
      orientation.unlock?.();
    } catch {
      // Orientation unlock unsupported.
    }
    return;
  }
  void orientation.lock?.(mode).catch(() => undefined);
}
