import type { ButtonHints, ButtonLabels } from "@/types/profile";

export interface DirectionalHints {
  up?: string;
  down?: string;
  left?: string;
  right?: string;
  baseCaption?: string;
  sideSummary?: string;
}

export interface MoveCardEntry {
  keys: string;
  action: string;
}

const CLICK_HINT_SHORT: Record<string, string> = {
  "Change Stance": "Stance",
  "Change Target": "Target",
  "Look / Focus": "Focus",
  "Camera Click": "Cam",
};

const DIR_VALUE_SHORT: Record<string, string> = {
  "wake-up": "Wake",
  "wake up": "Wake",
};

function cleanDirValue(raw: string): string {
  const trimmed = raw.trim().replace(/[.)]+$/, "");
  return DIR_VALUE_SHORT[trimmed.toLowerCase()] ?? trimmed;
}

function buildSideSummary(left?: string, right?: string): string | undefined {
  if (left && right) {
    return left === right ? `←/→ ${left}` : `← ${left} · → ${right}`;
  }
  if (left) return `← ${left}`;
  if (right) return `→ ${right}`;
  return undefined;
}

function applyDirectionToken(target: DirectionalHints, keyRaw: string, valueRaw: string): void {
  const key = keyRaw.trim().toLowerCase();
  const value = cleanDirValue(valueRaw);
  if (!value) return;

  if (key === "l/r" || key === "left/right") {
    target.left = value;
    target.right = value;
    return;
  }
  if (key === "u" || key === "up") target.up = value;
  else if (key === "d" || key === "down") target.down = value;
  else if (key === "l" || key === "left") target.left = value;
  else if (key === "r" || key === "right") target.right = value;
}

function parseInlinePairs(source: string, target: DirectionalHints): void {
  const pairRegex =
    /\b(l\/r|left\/right|up|down|left|right|u|d|l|r)\s*[:=]\s*([^,·/|;)]+?)(?=\s+(?:l\/r|left\/right|up|down|left|right|u|d|l|r)\s*[:=]|[,·/|;)]|$)/gi;
  let match = pairRegex.exec(source);
  while (match !== null) {
    applyDirectionToken(target, match[1] ?? "", match[2] ?? "");
    match = pairRegex.exec(source);
  }
}

export function parseDirectionalHints(
  hint: string,
  tips: string[],
  kind: "rightStick" | "dpad",
): DirectionalHints | null {
  const result: DirectionalHints = {};
  const tipPrefix = kind === "rightStick" ? /^\s*rs\b/i : /^\s*d-?pad\b/i;

  for (const tip of tips) {
    if (!tipPrefix.test(tip)) continue;
    const stripped = tip.replace(/^\s*(?:rs|d-?pad)\s*[:-]?\s*/i, "");
    // Strip repeated "RS " prefixes inside "RS Down: Pin · RS Up: Lift" so each pair matches cleanly.
    const normalized = stripped.replace(/\b(?:rs|d-?pad)\s+/gi, "");
    parseInlinePairs(normalized, result);
  }

  if (hint) {
    const parenMatch = /^([^(]+?)\s*\(([^)]+)\)\s*$/.exec(hint.trim());
    if (parenMatch) {
      result.baseCaption = parenMatch[1]?.trim();
      parseInlinePairs(parenMatch[2] ?? "", result);
    } else if (/[:=]/.test(hint)) {
      parseInlinePairs(hint, result);
    } else {
      result.baseCaption = hint.trim();
    }
  }

  if (!result.up && !result.down && !result.left && !result.right) {
    return null;
  }

  result.sideSummary = buildSideSummary(result.left, result.right);
  return result;
}

export function formatStickClickTag(buttonLabel: string, hint?: string): string {
  if (!hint) return buttonLabel;
  const trimmed = hint.trim();
  const mapped = CLICK_HINT_SHORT[trimmed];
  if (mapped) return `${buttonLabel} · ${mapped}`;
  const first = trimmed.split("/")[0]?.trim() ?? "";
  if (first && first.length <= 10 && first.toLowerCase() !== buttonLabel.toLowerCase()) {
    return `${buttonLabel} · ${first}`;
  }
  return buttonLabel;
}

export function formatPrefixedCaption(
  code: string | undefined,
  hint: string | undefined,
  fallback: string,
): string {
  const body = (hint || fallback).trim();
  if (!code) return body;
  if (!body) return code;
  if (body.toUpperCase().startsWith(code.toUpperCase())) return body;
  return `${code} · ${body}`;
}

export function buildMoveCardEntries(
  tips: string[],
  hints: ButtonHints,
  labels: ButtonLabels,
  maxEntries = 10,
): MoveCardEntry[] {
  const parsedTips: MoveCardEntry[] = [];
  for (const tip of tips) {
    const trimmed = tip.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0 || colonIdx > 18) continue;

    let keys = trimmed.slice(0, colonIdx).trim();
    let action = trimmed.slice(colonIdx + 1).trim();

    if (/^rs\s+/i.test(keys) && /\brs\s+/i.test(action)) {
      action = `${keys.replace(/^rs\s+/i, "")}: ${action.replace(/\brs\s+/gi, "")}`;
      keys = "RS";
    }
    if (keys && action) {
      parsedTips.push({ keys, action });
    }
  }

  if (parsedTips.length >= 2) {
    return parsedTips.slice(0, maxEntries);
  }

  const fallbackRows: Array<[string, string]> = [
    [labels.lt, hints.lt],
    [labels.rt, hints.rt],
    [labels.lb, hints.lb],
    [labels.rb, hints.rb],
    [labels.south, hints.south],
    [labels.east, hints.east],
    [labels.west, hints.west],
    [labels.north, hints.north],
    ["LS", hints.leftStick],
    ["RS", hints.rightStick],
  ];

  return fallbackRows
    .filter(([, action]) => Boolean(action.trim()))
    .slice(0, maxEntries)
    .map(([keys, action]) => ({ keys, action }));
}
