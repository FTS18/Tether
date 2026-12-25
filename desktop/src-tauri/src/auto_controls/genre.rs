const NON_GAME_EXES: &[&str] = &[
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
    "tether.exe",
    "tether-host.exe",
    "decklink.exe",
    "decklink-host.exe",
];

const GENRE_RULES: &[(&str, f32, &[&str])] = &[
    (
        "wrestling-brawler",
        0.72,
        &[
            "wrestling", "wwe", "brawler", "fighter", "fighting", "kombat", "smackdown", "boxing",
            "mma", "karate", "dojo", "streetfighter",
        ],
    ),
    (
        "racing-pedals",
        0.72,
        &[
            "racing", "rally", "drift", "motorsport", "formula", "speed", "drive", "kart", "carx",
            "grid", "burnout", "moto", "truck simulator",
        ],
    ),
    (
        "sports-football",
        0.70,
        &[
            "football", "soccer", "basketball", "cricket", "tennis", "baseball", "hockey", "golf",
            "ea sports", "2k2", "sports",
        ],
    ),
    (
        "shooter-fps",
        0.70,
        &[
            "shooter", "fps", "tps", "warfare", "strike", "tactical", "sniper", "zombie", "gun",
            "duty", "titanfall", "metro", "stalker", "bioshock", "left4dead",
        ],
    ),
    (
        "action-rpg",
        0.68,
        &[
            "souls", "rpg", "fantasy", "blade", "chronicle", "odyssey", "dragon", "knight",
            "quest", "legend", "shadows", "nioh", "diablo", "skyrim", "fallout",
        ],
    ),
    (
        "retro-dpad",
        0.66,
        &[
            "platformer", "metroidvania", "pixel", "roguelike", "emulator", "snes", "gba",
            "arcade", "tetris", "sonic", "mario",
        ],
    ),
];

#[derive(Debug, Clone)]
pub struct GenreClassification {
    pub profile_id: &'static str,
    pub confidence: f32,
    pub reason: &'static str,
}

pub fn is_likely_non_game(process_name: &str) -> bool {
    let lower = process_name.trim().to_lowercase();
    NON_GAME_EXES.contains(&lower.as_str())
}

pub fn classify_genre(
    process_name: &str,
    window_title: &str,
    exe_path: &str,
    steam_app_name: &str,
) -> Option<GenreClassification> {
    if is_likely_non_game(process_name) {
        return None;
    }
    let haystack = format!("{process_name} {window_title} {exe_path} {steam_app_name}")
        .to_lowercase();
    if haystack.trim().is_empty() {
        return None;
    }
    for (profile_id, confidence, keywords) in GENRE_RULES {
        for kw in *keywords {
            if haystack.contains(kw) {
                return Some(GenreClassification {
                    profile_id,
                    confidence: *confidence,
                    reason: kw,
                });
            }
        }
    }
    None
}
