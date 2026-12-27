import { useEffect, useState } from "react";
import { readStorage, writeStorage } from "@/lib/storage";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";
import type { GyroAimMode } from "@/hooks/useGyroSteering";

export type ColorScheme = "dark" | "light";

function readBool(key: string, fallback: boolean): boolean {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  return raw !== "false";
}

function readNum(key: string, fallback: number, min: number, max: number): number {
  const parsed = Number(readStorage(key) ?? "");
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function readPromptTheme(): PromptTheme {
  const raw = readStorage("tether.prompt_theme");
  if (raw === "pixel" || raw === "minimal" || raw === "modern") {
    return raw;
  }
  return "modern";
}

function readColorScheme(): ColorScheme {
  const raw = readStorage("tether.color_scheme");
  return raw === "light" ? "light" : "dark";
}

function readGyroMode(): GyroAimMode {
  const raw = readStorage("tether.gyro.mode");
  if (raw === "stick_rs" || raw === "racing" || raw === "ds4" || raw === "off") {
    return raw;
  }
  return "off";
}

function makeToggle(
  key: string,
  setter: React.Dispatch<React.SetStateAction<boolean>>,
): () => void {
  return () => {
    setter((prev) => {
      const next = !prev;
      writeStorage(key, String(next));
      return next;
    });
  };
}

export function useControllerPrefs() {
  const [showHints, setShowHints] = useState(() => readBool("tether.show_hints", true));
  const [rumbleEnabled, setRumbleEnabled] = useState(() => readBool("tether.rumble_enabled", true));
  const [showMacros, setShowMacros] = useState(() => readBool("tether.show_macros", true));
  const [showHud, setShowHud] = useState(() => readBool("tether.show_hud", true));
  const [promptTheme, setPromptThemeState] = useState<PromptTheme>(() => readPromptTheme());
  const [colorScheme, setColorSchemeState] = useState<ColorScheme>(() => readColorScheme());
  const [audioEnabled, setAudioEnabled] = useState(false);

  const [floatingStick, setFloatingStick] = useState(() => readBool("tether.stick.floating", false));
  const [slidePress, setSlidePress] = useState(() => readBool("tether.abxy.slide", true));
  const [stickDeadzone, setStickDeadzoneState] = useState(() =>
    readNum("tether.stick.deadzone", 0.08, 0.02, 0.25),
  );
  const [stickCurve, setStickCurveState] = useState(() =>
    readNum("tether.stick.curve", 1.35, 1.0, 2.5),
  );
  const [gyroMode, setGyroModeState] = useState<GyroAimMode>(() => readGyroMode());
  const [gyroSensitivity, setGyroSensitivityState] = useState(() =>
    readNum("tether.gyro.sens", 1.0, 0.4, 2.5),
  );

  useEffect(() => {
    document.documentElement.dataset.colorScheme = colorScheme;
  }, [colorScheme]);

  useEffect(() => {
    document.documentElement.dataset.promptTheme = promptTheme;
  }, [promptTheme]);

  const setPromptTheme = (theme: PromptTheme) => {
    setPromptThemeState(theme);
    writeStorage("tether.prompt_theme", theme);
  };

  const setColorScheme = (scheme: ColorScheme) => {
    setColorSchemeState(scheme);
    writeStorage("tether.color_scheme", scheme);
  };

  const toggleColorScheme = () => {
    setColorSchemeState((prev) => {
      const next: ColorScheme = prev === "dark" ? "light" : "dark";
      writeStorage("tether.color_scheme", next);
      return next;
    });
  };

  const setStickDeadzone = (value: number) => {
    const clamped = Math.max(0.02, Math.min(0.25, value));
    setStickDeadzoneState(clamped);
    writeStorage("tether.stick.deadzone", clamped.toFixed(2));
  };

  const setStickCurve = (value: number) => {
    const clamped = Math.max(1.0, Math.min(2.5, value));
    setStickCurveState(clamped);
    writeStorage("tether.stick.curve", clamped.toFixed(2));
  };

  const setGyroMode = (mode: GyroAimMode) => {
    setGyroModeState(mode);
    writeStorage("tether.gyro.mode", mode);
  };

  const setGyroSensitivity = (value: number) => {
    const clamped = Math.max(0.4, Math.min(2.5, value));
    setGyroSensitivityState(clamped);
    writeStorage("tether.gyro.sens", clamped.toFixed(2));
  };

  return {
    showHints,
    rumbleEnabled,
    showMacros,
    showHud,
    promptTheme,
    colorScheme,
    audioEnabled,
    floatingStick,
    slidePress,
    stickDeadzone,
    stickCurve,
    gyroMode,
    gyroSensitivity,
    toggleHints: makeToggle("tether.show_hints", setShowHints),
    toggleRumble: makeToggle("tether.rumble_enabled", setRumbleEnabled),
    toggleMacros: makeToggle("tether.show_macros", setShowMacros),
    toggleHud: makeToggle("tether.show_hud", setShowHud),
    toggleFloatingStick: makeToggle("tether.stick.floating", setFloatingStick),
    toggleSlidePress: makeToggle("tether.abxy.slide", setSlidePress),
    setStickDeadzone,
    setStickCurve,
    setGyroMode,
    setGyroSensitivity,
    setPromptTheme,
    setColorScheme,
    toggleColorScheme,
    toggleAudio: () => setAudioEnabled((prev) => !prev),
  };
}
