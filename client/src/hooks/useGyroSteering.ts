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
  onMotion?: (gyro: [number, number, number], accel: [number, number, number]) => void,
) {
  const onSteerRef = useRef(onSteer);
  const onMotionRef = useRef(onMotion);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onSteerRef.current = onSteer;
  }, [onSteer]);

  useEffect(() => {
    onMotionRef.current = onMotion;
  }, [onMotion]);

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

    const handleMotion = (event: DeviceMotionEvent) => {
      if (!onMotionRef.current) return;
      const r = event.rotationRate;
      const a = event.accelerationIncludingGravity;
      const gx = r?.beta ?? 0;
      const gy = r?.gamma ?? 0;
      const gz = r?.alpha ?? 0;
      // Convert m/s^2 to approximate g units expected by DS4ReportEx accel scaling.
      const ax = (a?.x ?? 0) / 9.80665;
      const ay = (a?.y ?? 0) / 9.80665;
      const az = (a?.z ?? 9.80665) / 9.80665;
      onMotionRef.current([gx, gy, gz], [ax, ay, az]);
    };

    window.addEventListener("deviceorientation", handleOrientation);
    window.addEventListener("devicemotion", handleMotion);
    return () => {
      window.removeEventListener("deviceorientation", handleOrientation);
      window.removeEventListener("devicemotion", handleMotion);
      onSteerRef.current({ x: 0, y: 0 });
    };
  }, [enabled]);

  return { error, requestPermission };
}
