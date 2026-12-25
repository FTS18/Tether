from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.models import ForegroundWindowInfo
from app.domain.profiles import ButtonHints, CreateBindingRequest
from app.main import create_app
from app.services.auto_controls.config_parsers import parse_game_config
from app.services.auto_controls.genre_classifier import classify_genre
from app.services.auto_controls.lookup_cache import AutoLookupCache, LookupCacheEntry
from app.services.auto_controls.prompt_parser import (
    extract_live_prompts,
    parse_controls_from_lines,
    parse_controls_from_structured,
)
from app.services.profile_resolver import ProfileResolver
from app.services.profile_store import ProfileStore


def test_prompt_parser_handles_singles_combos_and_hud() -> None:
    parsed = parse_controls_from_lines(
        [
            "A: Heavy Strike",
            "RT + A: Finisher",
            "[RB] Climb / Getup",
            "Left Stick: Move / Aim",
            "noise line",
        ]
    )
    assert parsed.hints.south == "Heavy Strike"
    assert parsed.hints.rb == "Climb / Getup"
    assert parsed.hints.left_stick == "Move / Aim"
    assert len(parsed.pending_macros) == 1
    assert parsed.pending_macros[0].rt == 1.0
    assert "RT + A: Finisher" in parsed.tips

    structured = parse_controls_from_structured(
        {"buttonHints": {"south": "Jump", "rt": "Fire"}, "tips": ["RT: Fire"]}
    )
    assert structured.hints.south == "Jump"
    assert structured.hints.rt == "Fire"
    assert structured.pending_macros == []

    prompts = extract_live_prompts(["[Y] Reverse!", "Press A Pin Opponent"])
    assert prompts[0] == {"key": "north", "label": "Reverse"}
    assert prompts[1]["key"] == "south"


def test_config_parsers_read_steam_vdf_and_unreal_ini(tmp_path: Path) -> None:
    game_dir = tmp_path / "MyGame"
    cfg_dir = game_dir / "controller_config"
    cfg_dir.mkdir(parents=True)
    exe = game_dir / "mygame.exe"
    exe.write_bytes(b"")

    (cfg_dir / "actions.vdf").write_text(
        '"Button A" "Grapple"\n"Button Y" "Counter"\n"Right Trigger" "Sprint"\n',
        encoding="utf-8",
    )
    res_vdf = parse_game_config("mygame.exe", str(exe))
    assert res_vdf is not None
    assert res_vdf.source == "steam_input"
    assert res_vdf.hints.south == "Grapple"
    assert res_vdf.hints.rt == "Sprint"

    unreal_dir = tmp_path / "UEGame"
    (unreal_dir / "Config").mkdir(parents=True)
    ue_exe = unreal_dir / "uegame.exe"
    ue_exe.write_bytes(b"")
    (unreal_dir / "Config" / "DefaultInput.ini").write_text(
        '+ActionMappings=(ActionName="Jump",Key=Gamepad_FaceButton_Bottom)\n'
        '+ActionMappings=(ActionName="Shoot",Key=Gamepad_RightTrigger)\n',
        encoding="utf-8",
    )
    res_ue = parse_game_config("uegame.exe", str(ue_exe))
    assert res_ue is not None
    assert res_ue.source == "config_parser"
    assert res_ue.hints.south == "Jump"
    assert res_ue.hints.rt == "Shoot"


def test_genre_classifier_and_non_game_skip() -> None:
    assert classify_genre("chrome.exe", "Tether") is None
    shooter = classify_genre("UnknownTactical.exe", "Tactical Shooter Demo")
    assert shooter is not None and shooter.profile_id == "shooter-fps"
    racing = classify_genre("DirtRallyCustom.exe", "Custom Rally")
    assert racing is not None and racing.profile_id == "racing-pedals"
    rpg = classify_genre("BladeSouls.exe", "Blade Souls")
    assert rpg is not None and rpg.profile_id == "action-rpg"


def test_waterfall_priority_and_menu_context(tmp_path: Path) -> None:
    store = ProfileStore(tmp_path)
    cache = AutoLookupCache(tmp_path)
    cache._record_entry(
        LookupCacheEntry(
            process_name="newgame.exe",
            title="New Game",
            found=True,
            fetched_at=9999999999.0,
            button_hints=ButtonHints(south="Vault"),
            tips=["A: Vault"],
        )
    )
    resolver = ProfileResolver(store, cache)

    lookup_res = resolver.resolve(
        ForegroundWindowInfo(process_name="newgame.exe", window_title="New Game")
    )
    assert lookup_res.source == "lookup_cache"
    assert lookup_res.button_hints.south == "Vault"

    store.upsert_binding(
        CreateBindingRequest(
            pattern="newgame.exe",
            profile_id="xbox-standard",
            source="scanned",
            confidence=0.8,
            button_hints=ButtonHints(south="Dash"),
        )
    )
    scanned_res = resolver.resolve(
        ForegroundWindowInfo(process_name="newgame.exe", window_title="New Game")
    )
    assert scanned_res.source == "scanned"
    assert scanned_res.button_hints.south == "Dash"

    menu_res = resolver.resolve(
        ForegroundWindowInfo(process_name="newgame.exe", window_title="New Game"),
        context_mode="menu",
    )
    assert menu_res.context_mode == "menu"
    assert menu_res.button_hints.south == "Confirm"
    assert menu_res.button_hints.east == "Back"

    store.upsert_binding(
        CreateBindingRequest(
            pattern="newgame.exe",
            profile_id="xbox-standard",
            source="user_override",
            confidence=1.0,
            button_hints=ButtonHints(south="Slide"),
        )
    )
    override_res = resolver.resolve(
        ForegroundWindowInfo(process_name="newgame.exe", window_title="New Game")
    )
    assert override_res.source == "user_override"
    assert override_res.button_hints.south == "Slide"


def test_auto_controls_api_endpoints(tmp_path: Path) -> None:
    settings = Settings(
        data_dir=tmp_path,
        driver_mode="noop",
        stream_enabled=False,
        audio_enabled=False,
        auto_lookup_enabled=False,
        prompt_watcher_enabled=False,
    )
    with TestClient(create_app(settings)) as client:
        status_resp = client.get("/api/auto-controls/status")
        assert status_resp.status_code == 200
        assert status_resp.json()["contextMode"] == "gameplay"

        override = client.post(
            "/api/auto-controls/override-hint",
            json={"processName": "TestGame.exe", "key": "south", "value": "Super Kick"},
        )
        assert override.status_code == 200
        assert override.json()["binding"]["source"] == "user_override"
        assert override.json()["binding"]["buttonHints"]["south"] == "Super Kick"

        ctx = client.post("/api/auto-controls/context", json={"mode": "menu"})
        assert ctx.status_code == 200
        assert ctx.json()["contextMode"] == "menu"

        watcher = client.post("/api/auto-controls/watcher", json={"enabled": False})
        assert watcher.status_code == 200
        assert watcher.json()["watcherEnabled"] is False
