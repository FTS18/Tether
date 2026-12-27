import { useCallback, useEffect, useRef, useState } from "react";
import type { StickState } from "@/types/controller";

export type GyroAimMode = "off" | "stick_rs" | "racing" | "ds4";

const MAX_TILT_DEG = 28;
const TILT_DEADZONE = 0.06;
const ROT_DEADZONE_DEG_S = 2.0;
const ROT_FULL_DEG_S = 140;

interface DeviceOrientationWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

interface UseGyroOptions {
  mode: GyroAimMode;
  sensitivity: number;
  onSteer: (state: StickState) => void;
  onAimStick: (state: StickState) => void;
  onMotion?: (gyro: [number, number, number], accel: [number, number, number]) => void;
}

export function useGyroSteering({
  mode,
  sensitivity,
  onSteer,
  onAimStick,
  onMotion,
}: UseGyroOptions) {
  const onSteerRef = useRef(onSteer);
  const onAimRef = useRef(onAimStick);
  const onMotionRef = useRef(onMotion);
  const sensRef = useRef(sensitivity);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onSteerRef.current = onSteer;
  }, [onSteer]);

  useEffect(() => {
    onAimRef.current = onAimStick;
  }, [onAimStick]);

  useEffect(() => {
    onMotionRef.current = onMotion;
  }, [onMotion]);

  useEffect(() => {
    sensRef.current = sensitivity;
  }, [sensitivity]);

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
    if (mode === "off") return;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (mode !== "racing") return;
      const tilt = (event.beta ?? 0) * sensRef.current;
      const raw = Math.max(-1, Math.min(1, tilt / MAX_TILT_DEG));
      const x = Math.abs(raw) < TILT_DEADZONE ? 0 : raw;
      onSteerRef.current({ x, y: 0 });
    };

    const handleMotion = (event: DeviceMotionEvent) => {
      const r = event.rotationRate;
      const a = event.accelerationIncludingGravity;
      const gx = r?.beta ?? 0;
      const gy = r?.gamma ?? 0;
      const gz = r?.alpha ?? 0;

      if (mode === "ds4" && onMotionRef.current) {
        // Convert m/s^2 to approximate g units expected by DS4ReportEx accel scaling.
        const ax = (a?.x ?? 0) / 9.80665;
        const ay = (a?.y ?? 0) / 9.80665;
        const az = (a?.z ?? 9.80665) / 9.80665;
        onMotionRef.current([gx, gy, gz], [ax, ay, az]);
      }

      if (mode === "stick_rs") {
        // In landscape, yaw maps to alpha/beta depending on Android orientation; gamma pitches up/down.
        const rawX = Math.abs(gz) < ROT_DEADZONE_DEG_S ? 0 : (-gz * sensRef.current) / ROT_FULL_DEG_S;
        const rawY = Math.abs(gy) < ROT_DEADZONE_DEG_S ? 0 : (gy * sensRef.current) / ROT_FULL_DEG_S;
        onAimRef.current({
          x: Math.max(-1, Math.min(1, rawX)),
          y: Math.max(-1, Math.min(1, rawY)),
        });
      }
    };

    window.addEventListener("deviceorientation", handleOrientation);
    window.addEventListener("devicemotion", handleMotion);
    return () => {
      window.removeEventListener("deviceorientation", handleOrientation);
      window.removeEventListener("devicemotion", handleMotion);
      if (mode === "racing") onSteerRef.current({ x: 0, y: 0 });
      if (mode === "stick_rs") onAimRef.current({ x: 0, y: 0 });
    };
  }, [mode]);

  return { error, requestPermission };
}
