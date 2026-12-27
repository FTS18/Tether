export type ControllerType = "xbox360" | "ds4" | "kbm";
export type LayoutKind = "standard" | "fighting" | "racing" | "retro";
export type SlotStatus = "empty" | "connected" | "reconnecting";
export type DriverKind = "vigem" | "kbm" | "noop";

export type ButtonName =
  | "south"
  | "east"
  | "west"
  | "north"
  | "lb"
  | "rb"
  | "back"
  | "start"
  | "guide"
  | "ls"
  | "rs"
  | "dpad_up"
  | "dpad_down"
  | "dpad_left"
  | "dpad_right";

export interface StickState {
  x: number;
  y: number;
}

export interface TouchPointInput {
  active: boolean;
  x: number;
  y: number;
  click?: boolean;
}

export interface InputSnapshot {
  buttons: ButtonName[];
  left_stick: StickState;
  right_stick: StickState;
  lt: number;
  rt: number;
  gyro?: [number, number, number];
  accel?: [number, number, number];
  touch?: TouchPointInput;
}

export interface DriverStatus {
  kind: DriverKind;
  available: boolean;
  reason: string;
}

export interface ActiveGameInfo {
  processName: string;
  windowTitle: string;
}

export const EMPTY_INPUT_SNAPSHOT: InputSnapshot = {
  buttons: [],
  left_stick: { x: 0, y: 0 },
  right_stick: { x: 0, y: 0 },
  lt: 0,
  rt: 0,
};
