/// Detects popular games protected by strict kernel anti-cheats that reject Interception.
const KNOWN_ANTICHEAT_RULES: &[(&str, &str)] = &[
    ("valorant", "Valorant (Vanguard)"),
    ("vgc", "Riot Vanguard"),
    ("fortniteclient", "Fortnite (EAC)"),
    ("r5apex", "Apex Legends (EAC)"),
    ("rustclient", "Rust (EAC)"),
    ("deadbydaylight", "Dead by Daylight (EAC)"),
    ("eldenring", "Elden Ring Online (EAC)"),
    ("tslgame", "PUBG (BattlEye)"),
    ("rainbowsix", "Rainbow Six Siege (BattlEye)"),
    ("destiny2", "Destiny 2 (BattlEye)"),
    ("escapefromtarkov", "Escape from Tarkov (BattlEye)"),
    ("cod.exe", "Call of Duty (Ricochet)"),
    ("modernwarfare", "Call of Duty (Ricochet)"),
    ("warzone", "Warzone (Ricochet)"),
    ("easyanticheat", "Easy Anti-Cheat"),
    ("beservice", "BattlEye"),
];

pub fn detect_anticheat_warning(
    process_name: &str,
    window_title: &str,
    interception_present: bool,
) -> Option<String> {
    if !interception_present {
        return None;
    }
    let proc_low = process_name.to_lowercase();
    let title_low = window_title.to_lowercase();
    for &(token, label) in KNOWN_ANTICHEAT_RULES {
        if proc_low.contains(token) || title_low.contains(token) {
            return Some(format!(
                "{label} detected while Interception is installed — uninstall it in the Keyboard tab before launching online."
            ));
        }
    }
    None
}
