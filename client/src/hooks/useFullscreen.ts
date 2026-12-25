import { useCallback, useEffect, useState } from "react";

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>;
}

interface OrientationWithLock {
  lock?: (orientation: "landscape") => Promise<void>;
  unlock?: () => void;
}

function readIsFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => readIsFullscreen());

  const supported =
    typeof document !== "undefined" &&
    (typeof document.documentElement.requestFullscreen === "function" ||
      typeof (document.documentElement as FullscreenElement).webkitRequestFullscreen === "function");

  useEffect(() => {
    const sync = () => setIsFullscreen(readIsFullscreen());
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const root = document.documentElement as FullscreenElement;

    try {
      if (readIsFullscreen()) {
        if (typeof doc.exitFullscreen === "function") {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === "function") {
          await doc.webkitExitFullscreen();
        }
        const orient = screen.orientation as OrientationWithLock | undefined;
        orient?.unlock?.();
        return;
      }

      if (typeof root.requestFullscreen === "function") {
        await root.requestFullscreen({ navigationUI: "hide" });
      } else if (typeof root.webkitRequestFullscreen === "function") {
        await root.webkitRequestFullscreen();
      }
      const orient = screen.orientation as OrientationWithLock | undefined;
      if (typeof orient?.lock === "function") {
        await orient.lock("landscape").catch(() => undefined);
      }
    } catch {
      // Fullscreen or orientation lock may be rejected by browser policy.
    }
  }, []);

  return { isFullscreen, supported, toggleFullscreen };
}
