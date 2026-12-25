import re
from dataclasses import dataclass
from typing import Any

from app.domain.models import ButtonName
from app.domain.profiles import ButtonHints, MacroCombo

TOKEN_TO_HINT_KEY: dict[str, str] = {
    "a": "south",
    "cross": "south",
    "b": "east",
    "circle": "east",
    "x": "west",
    "square": "west",
    "y": "north",
    "triangle": "north",
    "lb": "lb",
    "l1": "lb",
    "rb": "rb",
    "r1": "rb",
    "lt": "lt",
    "l2": "lt",
    "rt": "rt",
    "r2": "rt",
    "view": "back",
    "select": "back",
    "share": "back",
    "back": "back",
    "menu": "start",
    "start": "start",
    "options": "start",
    "xbox": "guide",
    "guide": "guide",
    "ps": "guide",
    "l3": "ls",
    "ls click": "ls",
    "left stick click": "ls",
    "r3": "rs",
    "rs click": "rs",
    "right stick click": "rs",
    "d-pad": "dpad",
    "dpad": "dpad",
    "ls": "leftStick",
    "left stick": "leftStick",
    "l stick": "leftStick",
    "rs": "rightStick",
    "right stick": "rightStick",
    "r stick": "rightStick",
}

HINT_KEY_TO_BUTTON: dict[str, ButtonName] = {
    "south": ButtonName.SOUTH,
    "east": ButtonName.EAST,
    "west": ButtonName.WEST,
    "north": ButtonName.NORTH,
    "lb": ButtonName.LB,
    "rb": ButtonName.RB,
    "back": ButtonName.BACK,
    "start": ButtonName.START,
    "guide": ButtonName.GUIDE,
    "ls": ButtonName.LS,
    "rs": ButtonName.RS,
}

_VALID_HINT_KEYS = set(ButtonHints.model_fields.keys()) | {"leftStick", "rightStick"}
_SINGLE_PAIR_RE = re.compile(
    r"^(?:\[\s*)?(left stick click|right stick click|left stick|right stick|"
    r"l stick|r stick|ls click|rs click|d-pad|dpad|triangle|circle|square|cross|"
    r"options|select|share|guide|start|menu|view|back|xbox|lb|rb|lt|rt|l1|r1|l2|r2|"
    r"l3|r3|ls|rs|a|b|x|y|ps)(?:\s*\]\s*[:=\-\u2013\u2014|]*\s*|\s*[:=\-\u2013\u2014|]+\s*)"
    r"(.{2,40})$",
    re.IGNORECASE,
)
_COMBO_RE = re.compile(
    r"^(lt|rt|l2|r2|lb|rb|l1|r1)\s*\+\s*(a|b|x|y|cross|circle|square|triangle)\s*[:=\-]+\s*(.{2,36})$",
    re.IGNORECASE,
)
_HUD_PROMPT_RE = re.compile(
    r"(?:\[\s*|\(\s*|\b)(lb|rb|lt|rt|l1|r1|l2|r2|l3|r3|a|b|x|y)\s*(?:\]|\)|\s+)\s*"
    r"([A-Za-z][A-Za-z /'-]{1,20})",
    re.IGNORECASE,
)

_HUD_NOISE_WORDS = {
    "the",
    "and",
    "for",
    "to",
    "of",
    "in",
    "on",
    "is",
    "it",
    "or",
    "as",
    "at",
    "be",
    "by",
    "no",
    "ok",
    "if",
    "my",
    "an",
}


@dataclass
class ParsedControls:
    hints: ButtonHints
    tips: list[str]
    pending_macros: list[MacroCombo]
    matched_count: int


def _clean_action(value: str, limit: int = 32) -> str:
    cleaned = re.sub(r"\s+", " ", value).strip(" .,:;-|")
    return cleaned[:limit]


def parse_controls_from_lines(lines: list[str]) -> ParsedControls:
    hints_data: dict[str, str] = {}
    tips: list[str] = []
    pending_macros: list[MacroCombo] = []
    seen_tips: set[str] = set()

    for raw_line in lines:
        line = re.sub(r"\s+", " ", raw_line).strip()
        if len(line) < 4:
            continue

        combo_match = _COMBO_RE.match(line)
        if combo_match:
            mod_tok = combo_match.group(1).lower()
            btn_tok = combo_match.group(2).lower()
            action = _clean_action(combo_match.group(3), 24)
            btn_hint_key = TOKEN_TO_HINT_KEY.get(btn_tok, "")
            btn_name = HINT_KEY_TO_BUTTON.get(btn_hint_key)
            if action and btn_name is not None and len(pending_macros) < 8:
                slug = re.sub(r"[^a-z0-9]+", "-", action.lower()).strip("-")[:24] or "combo"
                pending_macros.append(
                    MacroCombo(
                        id=f"scan-{slug}-{len(pending_macros)}",
                        label=action[:16],
                        buttons=[btn_name] if mod_tok in {"lt", "rt", "l2", "r2"} else [
                            HINT_KEY_TO_BUTTON[TOKEN_TO_HINT_KEY[mod_tok]],
                            btn_name,
                        ],
                        lt=1.0 if mod_tok in {"lt", "l2"} else 0.0,
                        rt=1.0 if mod_tok in {"rt", "r2"} else 0.0,
                        holdMs=220,
                    )
                )
            tip_text = f"{mod_tok.upper()} + {btn_tok.upper()}: {action}"
            if tip_text.lower() not in seen_tips and len(tips) < 10:
                seen_tips.add(tip_text.lower())
                tips.append(tip_text)
            continue

        pair_match = _SINGLE_PAIR_RE.match(line)
        if not pair_match:
            continue
        token = pair_match.group(1).lower()
        hint_key = TOKEN_TO_HINT_KEY.get(token)
        if not hint_key or hint_key not in _VALID_HINT_KEYS:
            continue
        limit = 40 if hint_key in {"dpad", "leftStick", "rightStick"} else 32
        action = _clean_action(pair_match.group(2), limit)
        if not action or action.lower() in _HUD_NOISE_WORDS:
            continue
        if hint_key not in hints_data:
            hints_data[hint_key] = action
        tip_text = f"{token.upper()}: {action}"
        if tip_text.lower() not in seen_tips and len(tips) < 10:
            seen_tips.add(tip_text.lower())
            tips.append(tip_text)

    hints = ButtonHints.model_validate(hints_data)
    return ParsedControls(
        hints=hints,
        tips=tips,
        pending_macros=pending_macros,
        matched_count=len(hints_data),
    )


def parse_controls_from_structured(payload: dict[str, Any]) -> ParsedControls:
    raw_hints = payload.get("buttonHints")
    hints_data: dict[str, str] = {}
    if isinstance(raw_hints, dict):
        for key, value in raw_hints.items():
            if key in _VALID_HINT_KEYS and isinstance(value, str) and value.strip():
                limit = 40 if key in {"dpad", "leftStick", "rightStick"} else 32
                hints_data[key] = _clean_action(value, limit)

    raw_tips = payload.get("tips")
    tips: list[str] = []
    if isinstance(raw_tips, list):
        for item in raw_tips[:10]:
            if isinstance(item, str) and item.strip():
                tips.append(item.strip()[:80])

    hints = ButtonHints.model_validate(hints_data)
    return ParsedControls(
        hints=hints,
        tips=tips,
        pending_macros=[],
        matched_count=len(hints_data),
    )


def extract_live_prompts(lines: list[str]) -> list[dict[str, str]]:
    found: list[dict[str, str]] = []
    seen_keys: set[str] = set()
    for raw_line in lines:
        for match in _HUD_PROMPT_RE.finditer(raw_line):
            tok = match.group(1).lower()
            action = _clean_action(match.group(2), 18)
            first_word = action.split(" ")[0].lower() if action else ""
            if not action or first_word in _HUD_NOISE_WORDS or len(action) < 3:
                continue
            key = TOKEN_TO_HINT_KEY.get(tok)
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            found.append({"key": key, "label": action})
            if len(found) >= 4:
                return found
    return found
