from pathlib import Path

from app.domain.models import ForegroundWindowInfo
from app.domain.profiles import ButtonHints, CreateBindingRequest
from app.services.profile_resolver import ProfileResolver
from app.services.profile_store import ProfileStore


def test_matches_builtin_game_presets(tmp_path: Path) -> None:
    store = ProfileStore(tmp_path)
    resolver = ProfileResolver(store)

    wwe = resolver.resolve(
        ForegroundWindowInfo(process_name="WWE2K25_x64.exe", window_title="WWE 2K25")
    )
    assert wwe.profile.id == "wrestling-brawler"
    assert wwe.controller_type == "xbox360"
    assert wwe.auto_mode is True
    assert wwe.button_hints.south == "Heavy Strike / Grapple"
    assert wwe.profile.features.stick_clicks is True

    forza = resolver.resolve(
        ForegroundWindowInfo(process_name="ForzaHorizon5.exe", window_title="Forza Horizon 5")
    )
    assert forza.profile.id == "racing-pedals"

    fallback = resolver.resolve(
        ForegroundWindowInfo(process_name="notepad.exe", window_title="notes.txt")
    )
    assert fallback.profile.id == "xbox-standard"
    assert fallback.matched_by is None


def test_user_binding_overrides_builtin_preset(tmp_path: Path) -> None:
    store = ProfileStore(tmp_path)
    store.upsert_binding(
        CreateBindingRequest(
            pattern="WWE2K25_x64.exe",
            profile_id="ds4-standard",
            controller_type="ds4",
            label="WWE DS4",
            button_hints=ButtonHints(south="Pin / Heavy"),
            tips=["Custom tip"],
        )
    )
    resolver = ProfileResolver(store)
    resolved = resolver.resolve(
        ForegroundWindowInfo(process_name="WWE2K25_x64.exe", window_title="WWE 2K25")
    )
    assert resolved.profile.id == "ds4-standard"
    assert resolved.controller_type == "ds4"
    assert resolved.matched_by == "binding:WWE2K25_x64.exe"
    assert resolved.button_hints.south == "Pin / Heavy"
    assert resolved.button_hints.east == "Cancel"
    assert resolved.tips == ["Custom tip"]
