import type { ButtonName, ControllerType, LayoutKind } from "@/types/controller";

export type FaceButtonLayout = "quad" | "six_button";

export type HintSource =
  | "manual"
  | "user_override"
  | "scanned"
  | "steam_input"
  | "config_parser"
  | "lookup_cache"
  | "genre_auto"
  | "preset"
  | "fallback";

export type ControlContext = "gameplay" | "menu";

export interface AutoLabelMeta {
  source: HintSource;
  sourceLabel: string;
  confidence: number;
  contextMode: ControlContext;
  pendingMacros: MacroCombo[];
  watcherEnabled: boolean;
}

export interface PromptPulseItem {
  key: string;
  label: string;
}

export interface ProfileFeatures {
  leftStick: boolean;
  rightStick: boolean;
  dpad: boolean;
  triggersAnalog: boolean;
  shoulders: boolean;
  faceButtons: FaceButtonLayout;
  systemButtons: boolean;
  stickClicks: boolean;
}

export interface ButtonLabels {
  south: string;
  east: string;
  west: string;
  north: string;
  lb: string;
  rb: string;
  lt: string;
  rt: string;
  back: string;
  start: string;
  guide: string;
  ls: string;
  rs: string;
}

export interface ButtonHints {
  south: string;
  east: string;
  west: string;
  north: string;
  lb: string;
  rb: string;
  lt: string;
  rt: string;
  back: string;
  start: string;
  guide: string;
  ls: string;
  rs: string;
  dpad: string;
  leftStick: string;
  rightStick: string;
}

export interface MacroCombo {
  id: string;
  label: string;
  buttons: ButtonName[];
  lt: number;
  rt: number;
  rightStickY: number;
  holdMs: number;
}

export interface ControllerProfile {
  id: string;
  name: string;
  description: string;
  controllerType: ControllerType;
  layoutKind: LayoutKind;
  matchPatterns: string[];
  features: ProfileFeatures;
  buttonLabels: ButtonLabels;
  buttonHints: ButtonHints;
  tips: string[];
  combos: MacroCombo[];
  builtIn: boolean;
}

export interface GameBinding {
  id: string;
  pattern: string;
  profileId: string;
  controllerType: ControllerType | null;
  label: string;
  buttonHints: ButtonHints | null;
  tips: string[] | null;
  combos: MacroCombo[] | null;
  pendingMacros?: MacroCombo[];
  source?: HintSource;
  confidence?: number;
}

export interface ResolvedProfile {
  profile: ControllerProfile;
  controllerType: ControllerType;
  matchedBy: string | null;
  processName: string;
  windowTitle: string;
  autoMode: boolean;
  source?: HintSource;
  sourceLabel?: string;
  confidence?: number;
  contextMode?: ControlContext;
  buttonHints: ButtonHints;
  menuHints?: ButtonHints | null;
  tips: string[];
  combos: MacroCombo[];
  pendingMacros?: MacroCombo[];
}

export const DEFAULT_AUTO_META: AutoLabelMeta = {
  source: "fallback",
  sourceLabel: "Standard",
  confidence: 0.25,
  contextMode: "gameplay",
  pendingMacros: [],
  watcherEnabled: false,
};

export const EMPTY_BUTTON_HINTS: ButtonHints = {
  south: "",
  east: "",
  west: "",
  north: "",
  lb: "",
  rb: "",
  lt: "",
  rt: "",
  back: "",
  start: "",
  guide: "",
  ls: "",
  rs: "",
  dpad: "",
  leftStick: "",
  rightStick: "",
};
