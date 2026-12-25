import { useCallback, useEffect, useRef } from "react";
import type { ButtonName, InputSnapshot, StickState, TouchPointInput } from "@/types/controller";
import { EMPTY_INPUT_SNAPSHOT } from "@/types/controller";
import type { MacroCombo } from "@/types/profile";

const SEND_INTERVAL_MS = 16;

function serializeSnapshot(state: InputSnapshot): string {
  const buttons = [...state.buttons].sort().join(",");
  const touchKey = state.touch
    ? `${state.touch.active ? 1 : 0}:${state.touch.click ? 1 : 0}:${state.touch.x.toFixed(3)}:${state.touch.y.toFixed(3)}`
    : "-";
  const gyroKey = state.gyro
    ? `${state.gyro[0].toFixed(1)},${state.gyro[1].toFixed(1)},${state.gyro[2].toFixed(1)}`
    : "-";
  const accelKey = state.accel
    ? `${state.accel[0].toFixed(2)},${state.accel[1].toFixed(2)},${state.accel[2].toFixed(2)}`
    : "-";
  return `${buttons}|${state.left_stick.x.toFixed(3)},${state.left_stick.y.toFixed(3)}|${state.right_stick.x.toFixed(3)},${state.right_stick.y.toFixed(3)}|${state.lt.toFixed(3)}|${state.rt.toFixed(3)}|${touchKey}|${gyroKey}|${accelKey}`;
}

export function useInputPump(onSend: (state: InputSnapshot) => void) {
  const pressedButtonsRef = useRef<Set<ButtonName>>(new Set());
  const leftStickRef = useRef<StickState>({ x: 0, y: 0 });
  const rightStickRef = useRef<StickState>({ x: 0, y: 0 });
  const triggersRef = useRef<{ lt: number; rt: number }>({ lt: 0, rt: 0 });
  const touchRef = useRef<TouchPointInput | null>(null);
  const gyroRef = useRef<[number, number, number] | null>(null);
  const accelRef = useRef<[number, number, number] | null>(null);
  const lastSerializedRef = useRef<string>("");
  const dirtyRef = useRef<boolean>(false);
  const onSendRef = useRef(onSend);

  useEffect(() => {
    onSendRef.current = onSend;
  }, [onSend]);

  const buildSnapshot = useCallback((): InputSnapshot => {
    const snap: InputSnapshot = {
      buttons: Array.from(pressedButtonsRef.current),
      left_stick: { ...leftStickRef.current },
      right_stick: { ...rightStickRef.current },
      lt: triggersRef.current.lt,
      rt: triggersRef.current.rt,
    };
    if (touchRef.current) snap.touch = { ...touchRef.current };
    if (gyroRef.current) snap.gyro = [...gyroRef.current] as [number, number, number];
    if (accelRef.current) snap.accel = [...accelRef.current] as [number, number, number];
    return snap;
  }, []);

  const flush = useCallback(() => {
    const snapshot = buildSnapshot();
    const signature = serializeSnapshot(snapshot);
    if (signature === lastSerializedRef.current) {
      dirtyRef.current = false;
      return;
    }
    lastSerializedRef.current = signature;
    dirtyRef.current = false;
    onSendRef.current(snapshot);
  }, [buildSnapshot]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (dirtyRef.current) {
        flush();
      }
    }, SEND_INTERVAL_MS);

    const handleBlur = () => {
      pressedButtonsRef.current.clear();
      leftStickRef.current = { x: 0, y: 0 };
      rightStickRef.current = { x: 0, y: 0 };
      triggersRef.current = { lt: 0, rt: 0 };
      touchRef.current = null;
      gyroRef.current = null;
      accelRef.current = null;
      dirtyRef.current = true;
      flush();
    };

    window.addEventListener("blur", handleBlur);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("blur", handleBlur);
    };
  }, [flush]);

  const setButton = useCallback((button: ButtonName, pressed: boolean) => {
    const set = pressedButtonsRef.current;
    const has = set.has(button);
    if (pressed && !has) {
      set.add(button);
      dirtyRef.current = true;
      flush();
    } else if (!pressed && has) {
      set.delete(button);
      dirtyRef.current = true;
      flush();
    }
  }, [flush]);

  const setDpad = useCallback((directions: ButtonName[]) => {
    const set = pressedButtonsRef.current;
    const dpadKeys: ButtonName[] = ["dpad_up", "dpad_down", "dpad_left", "dpad_right"];
    const next = new Set(directions);
    let changed = false;
    for (const key of dpadKeys) {
      const want = next.has(key);
      if (want && !set.has(key)) {
        set.add(key);
        changed = true;
      } else if (!want && set.has(key)) {
        set.delete(key);
        changed = true;
      }
    }
    if (changed) {
      dirtyRef.current = true;
      flush();
    }
  }, [flush]);

  const setStick = useCallback((side: "left" | "right", state: StickState) => {
    const clamped: StickState = {
      x: Math.max(-1, Math.min(1, state.x)),
      y: Math.max(-1, Math.min(1, state.y)),
    };
    if (side === "left") {
      leftStickRef.current = clamped;
    } else {
      rightStickRef.current = clamped;
    }
    dirtyRef.current = true;
  }, []);

  const setTrigger = useCallback((side: "lt" | "rt", value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    if (triggersRef.current[side] !== clamped) {
      triggersRef.current = { ...triggersRef.current, [side]: clamped };
      dirtyRef.current = true;
      if (clamped === 0 || clamped === 1) {
        flush();
      }
    }
  }, [flush]);

  const setTouch = useCallback(
    (touch: TouchPointInput | null) => {
      touchRef.current = touch;
      dirtyRef.current = true;
      if (!touch || touch.click) {
        flush();
      }
    },
    [flush],
  );

  const setMotion = useCallback(
    (gyro: [number, number, number], accel: [number, number, number]) => {
      gyroRef.current = gyro;
      accelRef.current = accel;
      dirtyRef.current = true;
    },
    [],
  );

  const resetAll = useCallback(() => {
    pressedButtonsRef.current.clear();
    leftStickRef.current = { x: 0, y: 0 };
    rightStickRef.current = { x: 0, y: 0 };
    triggersRef.current = { lt: 0, rt: 0 };
    touchRef.current = null;
    gyroRef.current = null;
    accelRef.current = null;
    lastSerializedRef.current = "";
    onSendRef.current(EMPTY_INPUT_SNAPSHOT);
  }, []);

  const runCombo = useCallback(
    (combo: MacroCombo) => {
      for (const btn of combo.buttons) {
        pressedButtonsRef.current.add(btn);
      }
      if (combo.lt > 0) triggersRef.current = { ...triggersRef.current, lt: combo.lt };
      if (combo.rt > 0) triggersRef.current = { ...triggersRef.current, rt: combo.rt };
      if (combo.rightStickY !== 0) {
        rightStickRef.current = { x: rightStickRef.current.x, y: combo.rightStickY };
      }
      dirtyRef.current = true;
      flush();

      window.setTimeout(() => {
        for (const btn of combo.buttons) {
          pressedButtonsRef.current.delete(btn);
        }
        if (combo.lt > 0) triggersRef.current = { ...triggersRef.current, lt: 0 };
        if (combo.rt > 0) triggersRef.current = { ...triggersRef.current, rt: 0 };
        if (combo.rightStickY !== 0) {
          rightStickRef.current = { x: rightStickRef.current.x, y: 0 };
        }
        dirtyRef.current = true;
        flush();
      }, combo.holdMs);
    },
    [flush],
  );

  return { setButton, setDpad, setStick, setTrigger, setTouch, setMotion, resetAll, runCombo };
}
