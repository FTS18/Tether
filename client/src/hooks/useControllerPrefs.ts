import { useEffect, useState } from "react";
import { readStorage, writeStorage } from "@/lib/storage";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";

export type ColorScheme = "dark" | "light";

function readBool(key: string, fallback: boolean): boolean {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  return raw !== "false";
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

  return {
    showHints,
    rumbleEnabled,
    showMacros,
    showHud,
    promptTheme,
    colorScheme,
    audioEnabled,
    toggleHints: makeToggle("tether.show_hints", setShowHints),
    toggleRumble: makeToggle("tether.rumble_enabled", setRumbleEnabled),
    toggleMacros: makeToggle("tether.show_macros", setShowMacros),
    toggleHud: makeToggle("tether.show_hud", setShowHud),
    setPromptTheme,
    setColorScheme,
    toggleColorScheme,
    toggleAudio: () => setAudioEnabled((prev) => !prev),
  };
}
