import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.domain.profiles import ButtonHints
from app.services.auto_controls.prompt_parser import parse_controls_from_lines

_MAX_CONFIG_BYTES = 262_144

_EMULATOR_DIRS = {
    "retroarch": "RetroArch",
    "pcsx2": "PCSX2",
    "dolphin": "Dolphin Emulator",
    "ppsspp": "PPSSPP",
}

_VDF_PAIR_RE = re.compile(r'"([^"]{1,64})"\s+"([^"]{1,80})"')
_INI_ACTION_RE = re.compile(
    r'ActionName="?([A-Za-z0-9_ ]{2,28})"?.*Key=Gamepad_([A-Za-z_]+)',
    re.IGNORECASE,
)

_UE_KEY_MAP: dict[str, str] = {
    "FaceButton_Bottom": "south",
    "FaceButton_Right": "east",
    "FaceButton_Left": "west",
    "FaceButton_Top": "north",
    "LeftShoulder": "lb",
    "RightShoulder": "rb",
    "LeftTrigger": "lt",
    "RightTrigger": "rt",
    "Special_Left": "back",
    "Special_Right": "start",
    "LeftThumbstick": "ls",
    "RightThumbstick": "rs",
}


@dataclass
class ParsedConfigResult:
    source: Literal["steam_input", "config_parser"]
    matched_by: str
    hints: ButtonHints
    tips: list[str]
    confidence: float
    game_name: str = ""


def _read_bounded(path: Path) -> str:
    try:
        if not path.is_file() or path.stat().st_size > _MAX_CONFIG_BYTES:
            return ""
        return path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def _find_game_root(exe_path: str) -> Path | None:
    if not exe_path:
        return None
    path = Path(exe_path)
    if not path.parent.exists():
        return None
    return path.parent


def read_steam_app_name(exe_path: str) -> str:
    root = _find_game_root(exe_path)
    if root is None:
        return ""
    for parent in [root, *root.parents[:5]]:
        if parent.name.lower() != "common" or parent.parent.name.lower() != "steamapps":
            continue
        steamapps = parent.parent
        for acf in steamapps.glob("appmanifest_*.acf"):
            content = _read_bounded(acf)
            if not content:
                continue
            pairs = dict(_VDF_PAIR_RE.findall(content))
            installdir = pairs.get("installdir", "").lower()
            if installdir and installdir in str(root).lower():
                return str(pairs.get("name", ""))
    return ""


def _parse_steam_vdf(root: Path) -> ParsedConfigResult | None:
    candidates: list[Path] = []
    for parent in [root, *root.parents[:2]]:
        candidates.extend(parent.glob("*.vdf"))
        for sub in ("controller_config", "input", "steam_input"):
            sub_dir = parent / sub
            if sub_dir.is_dir():
                candidates.extend(list(sub_dir.glob("*.vdf"))[:4])

    for vdf in candidates[:6]:
        content = _read_bounded(vdf)
        if not content:
            continue
        pairs = _VDF_PAIR_RE.findall(content)
        hints_data: dict[str, str] = {}
        for key, value in pairs:
            clean_key = key.lower().replace("_", " ").strip()
            clean_val = value.replace("_", " ").strip()
            if not clean_val or clean_val.startswith("#"):
                continue
            if clean_key in {"button a", "south"}:
                hints_data["south"] = clean_val[:32]
            elif clean_key in {"button b", "east"}:
                hints_data["east"] = clean_val[:32]
            elif clean_key in {"button x", "west"}:
                hints_data["west"] = clean_val[:32]
            elif clean_key in {"button y", "north"}:
                hints_data["north"] = clean_val[:32]
            elif clean_key in {"left bumper", "lb"}:
                hints_data["lb"] = clean_val[:32]
            elif clean_key in {"right bumper", "rb"}:
                hints_data["rb"] = clean_val[:32]
            elif clean_key in {"left trigger", "lt"}:
                hints_data["lt"] = clean_val[:32]
            elif clean_key in {"right trigger", "rt"}:
                hints_data["rt"] = clean_val[:32]
        if len(hints_data) >= 2:
            return ParsedConfigResult(
                source="steam_input",
                matched_by=f"steam_vdf:{vdf.name}",
                hints=ButtonHints.model_validate(hints_data),
                tips=[f"{k.upper()}: {v}" for k, v in list(hints_data.items())[:8]],
                confidence=0.9,
            )
    return None


def _parse_unreal_ini(root: Path) -> ParsedConfigResult | None:
    candidates: list[Path] = []
    for parent in [root, *root.parents[:3]]:
        for rel in ("Config/DefaultInput.ini", "Saved/Config/Windows/Input.ini", "Input.ini"):
            candidates.append(parent / rel)

    for ini_path in candidates:
        content = _read_bounded(ini_path)
        if not content:
            continue
        hints_data: dict[str, str] = {}
        for match in _INI_ACTION_RE.finditer(content):
            action = match.group(1).replace("_", " ").strip()[:32]
            hint_key = _UE_KEY_MAP.get(match.group(2))
            if hint_key and action and hint_key not in hints_data:
                hints_data[hint_key] = action
        if len(hints_data) >= 2:
            return ParsedConfigResult(
                source="config_parser",
                matched_by=f"unreal_ini:{ini_path.name}",
                hints=ButtonHints.model_validate(hints_data),
                tips=[f"{k.upper()}: {v}" for k, v in list(hints_data.items())[:8]],
                confidence=0.85,
            )
    return None


def _parse_emulator_config(process_name: str) -> ParsedConfigResult | None:
    proc_lower = process_name.lower()
    folder_name = next((v for k, v in _EMULATOR_DIRS.items() if k in proc_lower), None)
    if folder_name is None:
        return None

    search_roots = [
        Path(os.environ.get("APPDATA", "")) / folder_name,
        Path(os.environ.get("USERPROFILE", "")) / "Documents" / folder_name,
    ]
    for base in search_roots:
        if not base.is_dir():
            continue
        for fname in ("retroarch.cfg", "GCPadNew.ini", "PCSX2.ini", "controls.ini"):
            candidate = base / fname
            content = _read_bounded(candidate)
            if not content:
                continue
            parsed = parse_controls_from_lines(content.splitlines()[:250])
            if parsed.matched_count >= 2:
                return ParsedConfigResult(
                    source="config_parser",
                    matched_by=f"emulator:{fname}",
                    hints=parsed.hints,
                    tips=parsed.tips,
                    confidence=0.8,
                )
    return None


def parse_game_config(process_name: str, exe_path: str) -> ParsedConfigResult | None:
    root = _find_game_root(exe_path)
    if root is not None:
        vdf = _parse_steam_vdf(root)
        if vdf is not None:
            return vdf
        unreal = _parse_unreal_ini(root)
        if unreal is not None:
            return unreal
    return _parse_emulator_config(process_name)
