import { describe, expect, it } from "vitest";
import { EMPTY_BUTTON_HINTS } from "@/types/profile";
import {
  buildMoveCardEntries,
  formatPrefixedCaption,
  formatStickClickTag,
  parseDirectionalHints,
} from "@/lib/directionalHints";

const SAMPLE_LABELS = {
  south: "A",
  east: "B",
  west: "X",
  north: "Y",
  lb: "LB",
  rb: "RB",
  lt: "LT",
  rt: "RT",
  back: "View",
  start: "Menu",
  guide: "Xbox",
  ls: "L3",
  rs: "R3",
};

describe("directionalHints", () => {
  it("extracts RS directional labels from brawler hint and tips", () => {
    const parsed = parseDirectionalHints(
      "Down:Pin · Up:Lift",
      ["RS Down: Pin · RS Up: Lift · RS L/R: Roll"],
      "rightStick",
    );
    expect(parsed).toEqual({
      up: "Lift",
      down: "Pin",
      left: "Roll",
      right: "Roll",
      sideSummary: "←/→ Roll",
    });
  });

  it("extracts D-Pad taunt directions including Payback from tips", () => {
    const parsed = parseDirectionalHints(
      "Taunts (U:Wake L:Crowd R:Opp)",
      ["D-Pad: Up=Wake-Up, L=Crowd, R=Opp, D=Payback"],
      "dpad",
    );
    expect(parsed).toEqual({
      baseCaption: "Taunts",
      up: "Wake",
      down: "Payback",
      left: "Crowd",
      right: "Opp",
      sideSummary: "← Crowd · → Opp",
    });
  });

  it("returns null for non-directional generic hints", () => {
    expect(parseDirectionalHints("Camera", [], "rightStick")).toBeNull();
    expect(parseDirectionalHints("Quick Menu / Switch", [], "dpad")).toBeNull();
  });

  it("formats stick click tags and prefixed captions cleanly", () => {
    expect(formatStickClickTag("L3", "Change Stance")).toBe("L3 · Stance");
    expect(formatStickClickTag("R3", "Change Target")).toBe("R3 · Target");
    expect(formatPrefixedCaption("LS", "Move / Aim", "L")).toBe("LS · Move / Aim");
    expect(formatPrefixedCaption("RS", "RS · Camera", "R")).toBe("RS · Camera");
  });

  it("builds move-card entries from keyed tips or falls back to button hints", () => {
    const tipEntries = buildMoveCardEntries(
      [
        "RT + A: Finisher / Super Finisher",
        "RS Down: Pin · RS Up: Lift · RS L/R: Roll",
      ],
      EMPTY_BUTTON_HINTS,
      SAMPLE_LABELS,
    );
    expect(tipEntries).toEqual([
      { keys: "RT + A", action: "Finisher / Super Finisher" },
      { keys: "RS", action: "Down: Pin · Up: Lift · L/R: Roll" },
    ]);

    const fallback = buildMoveCardEntries(
      ["Add a game rule on the Host Dashboard."],
      { ...EMPTY_BUTTON_HINTS, lt: "Aim / Brake", rt: "Fire / Gas" },
      SAMPLE_LABELS,
    );
    expect(fallback).toEqual([
      { keys: "LT", action: "Aim / Brake" },
      { keys: "RT", action: "Fire / Gas" },
    ]);
  });
});
