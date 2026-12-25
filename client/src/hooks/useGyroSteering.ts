import { useCallback, useEffect, useRef, useState } from "react";
import type { StickState } from "@/types/controller";

const MAX_TILT_DEG = 28;
const DEADZONE = 0.06;

interface DeviceOrientationWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

export function useGyroSteering(
  enabled: boolean,
  onSteer: (state: StickState) => void,
) {
  const onSteerRef = useRef(onSteer);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onSteerRef.current = onSteer;
  }, [onSteer]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      setError("Motion sensors unavailable on this device.");
      return false;
    }
    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationWithPermission;
    if (typeof ctor.requestPermission === "function") {
      try {
        const result = await ctor.requestPermission();
        if (result !== "granted") {
          setError("Motion permission denied.");
          return false;
        }
      } catch {
        setError("Motion permission requires HTTPS.");
        return false;
      }
    }
    setError(null);
    return true;
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleOrientation = (event: DeviceOrientationEvent) => {
      // In landscape mode beta tilts left/right steering; clamp and apply small deadzone.
      const tilt = event.beta ?? 0;
      const raw = Math.max(-1, Math.min(1, tilt / MAX_TILT_DEG));
      const x = Math.abs(raw) < DEADZONE ? 0 : raw;
      onSteerRef.current({ x, y: 0 });
    };

    window.addEventListener("deviceorientation", handleOrientation);
    return () => {
      window.removeEventListener("deviceorientation", handleOrientation);
      onSteerRef.current({ x: 0, y: 0 });
    };
  }, [enabled]);

  return { error, requestPermission };
}
