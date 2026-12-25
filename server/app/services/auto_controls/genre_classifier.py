from dataclasses import dataclass

_NON_GAME_EXES = {
    "explorer.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "brave.exe",
    "code.exe",
    "devenv.exe",
    "powershell.exe",
    "pwsh.exe",
    "cmd.exe",
    "windowsterminal.exe",
    "notepad.exe",
    "discord.exe",
    "spotify.exe",
    "taskmgr.exe",
    "settings.exe",
    "systemsettings.exe",
    "antigravity.exe",
}

_GENRE_RULES: list[tuple[str, float, tuple[str, ...]]] = [
    (
        "wrestling-brawler",
        0.72,
        (
            "wrestling",
            "wwe",
            "brawler",
            "fighter",
            "fighting",
            "kombat",
            "arcade stick",
            "ring",
            "smackdown",
            "boxing",
            "mma",
            "karate",
            "dojo",
            "streetfighter",
        ),
    ),
    (
        "racing-pedals",
        0.72,
        (
            "racing",
            "rally",
            "drift",
            "motorsport",
            "formula",
            "speed",
            "drive",
            "kart",
            "carx",
            "grid",
            "burnout",
            "moto",
            "truck simulator",
        ),
    ),
    (
        "sports-football",
        0.7,
        (
            "football",
            "soccer",
            "basketball",
            "cricket",
            "tennis",
            "baseball",
            "hockey",
            "golf",
            "ea sports",
            "2k2",
            "sports",
        ),
    ),
    (
        "shooter-fps",
        0.7,
        (
            "shooter",
            "fps",
            "tps",
            "warfare",
            "strike",
            "tactical",
            "sniper",
            "zombie",
            "gun",
            "duty",
            "titanfall",
            "metro",
            "stalker",
            "bioshock",
            "left4dead",
        ),
    ),
    (
        "action-rpg",
        0.68,
        (
            "souls",
            "rpg",
            "fantasy",
            "blade",
            "chronicle",
            "odyssey",
            "dragon",
            "knight",
            "quest",
            "legend",
            "shadows",
            "nioh",
            "diablo",
            "skyrim",
            "fallout",
        ),
    ),
    (
        "retro-dpad",
        0.66,
        (
            "platformer",
            "metroidvania",
            "pixel",
            "roguelike",
            "emulator",
            "snes",
            "gba",
            "arcade",
            "tetris",
            "sonic",
            "mario",
        ),
    ),
]


@dataclass
class GenreClassification:
    profile_id: str
    confidence: float
    reason: str


def is_likely_non_game(process_name: str) -> bool:
    return process_name.strip().lower() in _NON_GAME_EXES


def classify_genre(
    process_name: str,
    window_title: str,
    exe_path: str = "",
    steam_app_name: str = "",
) -> GenreClassification | None:
    if is_likely_non_game(process_name):
        return None
    haystack = f"{process_name} {window_title} {exe_path} {steam_app_name}".lower()
    if not haystack.strip():
        return None

    for profile_id, confidence, keywords in _GENRE_RULES:
        for keyword in keywords:
            if keyword in haystack:
                return GenreClassification(
                    profile_id=profile_id,
                    confidence=confidence,
                    reason=keyword,
                )
    return None
