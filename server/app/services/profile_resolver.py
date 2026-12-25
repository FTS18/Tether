from app.domain.models import ControlContext, ControllerType, ForegroundWindowInfo, HintSource
from app.domain.profiles import (
    DEFAULT_MENU_HINTS,
    SOURCE_LABELS,
    ButtonHints,
    ControllerProfile,
    GameBinding,
    ResolvedProfile,
    merge_hints,
)
from app.services.auto_controls.config_parsers import (
    ParsedConfigResult,
    parse_game_config,
    read_steam_app_name,
)
from app.services.auto_controls.genre_classifier import classify_genre
from app.services.auto_controls.lookup_cache import AutoLookupCache
from app.services.profile_store import ProfileStore

_FALLBACK_PROFILE_ID = "xbox-standard"

_BINDING_PRIORITY: dict[HintSource, int] = {
    "user_override": 1,
    "scanned": 2,
    "steam_input": 3,
    "config_parser": 4,
    "preset": 5,
    "lookup_cache": 6,
    "genre_auto": 7,
    "fallback": 8,
    "manual": 0,
}


def _apply_context(
    gameplay_hints: ButtonHints,
    profile_menu: ButtonHints | None,
    binding_menu: ButtonHints | None,
    context_mode: ControlContext,
) -> ButtonHints:
    if context_mode == "menu":
        base_menu = profile_menu or DEFAULT_MENU_HINTS
        return merge_hints(base_menu, binding_menu)
    return gameplay_hints


class ProfileResolver:
    def __init__(self, store: ProfileStore, lookup_cache: AutoLookupCache | None = None) -> None:
        self._store = store
        self._lookup_cache = lookup_cache
        self._config_cache: dict[tuple[str, str], ParsedConfigResult | None] = {}
        self._steam_name_cache: dict[str, str] = {}

    def invalidate_config_cache(self) -> None:
        self._config_cache.clear()

    def _get_parsed_config(self, window: ForegroundWindowInfo) -> ParsedConfigResult | None:
        key = (window.process_name.lower(), window.exe_path.lower())
        if not key[0] and not key[1]:
            return None
        if key not in self._config_cache:
            self._config_cache[key] = parse_game_config(window.process_name, window.exe_path)
        return self._config_cache[key]

    def _get_steam_name(self, exe_path: str) -> str:
        if not exe_path:
            return ""
        key = exe_path.lower()
        if key not in self._steam_name_cache:
            self._steam_name_cache[key] = read_steam_app_name(exe_path)
        return self._steam_name_cache[key]

    def _find_preset_match(self, haystack: str) -> tuple[ControllerProfile, str] | None:
        for profile in self._store.list_profiles():
            for pattern in profile.match_patterns:
                needle = pattern.lower()
                if needle and needle in haystack:
                    return profile, pattern
        return None

    def _find_best_binding(self, haystack: str) -> GameBinding | None:
        matches: list[GameBinding] = []
        for binding in self._store.list_bindings():
            needle = binding.pattern.lower()
            if needle and needle in haystack:
                matches.append(binding)
        if not matches:
            return None
        matches.sort(key=lambda b: _BINDING_PRIORITY.get(b.source, 9))
        return matches[0]

    def resolve(
        self,
        window: ForegroundWindowInfo,
        manual_profile_id: str | None = None,
        manual_controller_type: ControllerType | None = None,
        context_mode: ControlContext = "gameplay",
    ) -> ResolvedProfile:
        if manual_profile_id is not None:
            profile = self._store.get_profile(manual_profile_id)
            ctype = manual_controller_type or profile.controller_type
            hints = _apply_context(profile.button_hints, profile.menu_hints, None, context_mode)
            return ResolvedProfile(
                profile=profile,
                controller_type=ctype,
                matched_by="manual",
                process_name=window.process_name,
                window_title=window.window_title,
                auto_mode=False,
                source="manual",
                source_label=SOURCE_LABELS["manual"],
                confidence=1.0,
                context_mode=context_mode,
                button_hints=hints,
                menu_hints=profile.menu_hints or DEFAULT_MENU_HINTS,
                tips=list(profile.tips),
                combos=list(profile.combos),
            )

        haystack = f"{window.process_name} {window.window_title}".strip().lower()

        if haystack:
            binding = self._find_best_binding(haystack)
            if binding is not None:
                profile = self._store.get_profile(binding.profile_id)
                ctype = binding.controller_type or profile.controller_type
                gameplay_hints = merge_hints(profile.button_hints, binding.button_hints)
                hints = _apply_context(
                    gameplay_hints,
                    profile.menu_hints,
                    binding.menu_hints,
                    context_mode,
                )
                return ResolvedProfile(
                    profile=profile,
                    controller_type=ctype,
                    matched_by=f"binding:{binding.pattern}",
                    process_name=window.process_name,
                    window_title=window.window_title,
                    auto_mode=True,
                    source=binding.source,
                    source_label=SOURCE_LABELS[binding.source],
                    confidence=binding.confidence,
                    context_mode=context_mode,
                    button_hints=hints,
                    menu_hints=binding.menu_hints or profile.menu_hints or DEFAULT_MENU_HINTS,
                    tips=binding.tips if binding.tips is not None else list(profile.tips),
                    combos=binding.combos if binding.combos is not None else list(profile.combos),
                    pending_macros=list(binding.pending_macros),
                )

        preset_match = self._find_preset_match(haystack) if haystack else None
        parsed_cfg = self._get_parsed_config(window)
        if parsed_cfg is not None:
            base_profile = (
                preset_match[0]
                if preset_match is not None
                else self._store.get_profile(_FALLBACK_PROFILE_ID)
            )
            gameplay_hints = merge_hints(base_profile.button_hints, parsed_cfg.hints)
            hints = _apply_context(gameplay_hints, base_profile.menu_hints, None, context_mode)
            return ResolvedProfile(
                profile=base_profile,
                controller_type=manual_controller_type or base_profile.controller_type,
                matched_by=parsed_cfg.matched_by,
                process_name=window.process_name,
                window_title=window.window_title,
                auto_mode=True,
                source=parsed_cfg.source,
                source_label=SOURCE_LABELS[parsed_cfg.source],
                confidence=parsed_cfg.confidence,
                context_mode=context_mode,
                button_hints=hints,
                menu_hints=base_profile.menu_hints or DEFAULT_MENU_HINTS,
                tips=parsed_cfg.tips or list(base_profile.tips),
                combos=list(base_profile.combos),
            )

        if preset_match is not None:
            profile, pattern = preset_match
            hints = _apply_context(profile.button_hints, profile.menu_hints, None, context_mode)
            return ResolvedProfile(
                profile=profile,
                controller_type=manual_controller_type or profile.controller_type,
                matched_by=f"preset:{pattern}",
                process_name=window.process_name,
                window_title=window.window_title,
                auto_mode=True,
                source="preset",
                source_label=SOURCE_LABELS["preset"],
                confidence=0.92,
                context_mode=context_mode,
                button_hints=hints,
                menu_hints=profile.menu_hints or DEFAULT_MENU_HINTS,
                tips=list(profile.tips),
                combos=list(profile.combos),
            )

        steam_name = self._get_steam_name(window.exe_path)
        genre = classify_genre(
            window.process_name,
            window.window_title,
            window.exe_path,
            steam_name,
        )
        base_profile = (
            self._store.get_profile(genre.profile_id)
            if genre is not None
            else self._store.get_profile(_FALLBACK_PROFILE_ID)
        )

        if self._lookup_cache is not None and window.process_name:
            cached = self._lookup_cache.get(window.process_name)
            if cached is not None and cached.found:
                gameplay_hints = merge_hints(base_profile.button_hints, cached.button_hints)
                hints = _apply_context(gameplay_hints, base_profile.menu_hints, None, context_mode)
                return ResolvedProfile(
                    profile=base_profile,
                    controller_type=manual_controller_type or base_profile.controller_type,
                    matched_by=f"lookup:{cached.title or cached.process_name}",
                    process_name=window.process_name,
                    window_title=window.window_title,
                    auto_mode=True,
                    source="lookup_cache",
                    source_label=SOURCE_LABELS["lookup_cache"],
                    confidence=0.78,
                    context_mode=context_mode,
                    button_hints=hints,
                    menu_hints=base_profile.menu_hints or DEFAULT_MENU_HINTS,
                    tips=cached.tips or list(base_profile.tips),
                    combos=list(base_profile.combos),
                    pending_macros=list(cached.pending_macros),
                )

        if genre is not None:
            hints = _apply_context(
                base_profile.button_hints,
                base_profile.menu_hints,
                None,
                context_mode,
            )
            return ResolvedProfile(
                profile=base_profile,
                controller_type=manual_controller_type or base_profile.controller_type,
                matched_by=f"genre:{genre.reason}",
                process_name=window.process_name,
                window_title=window.window_title,
                auto_mode=True,
                source="genre_auto",
                source_label=SOURCE_LABELS["genre_auto"],
                confidence=genre.confidence,
                context_mode=context_mode,
                button_hints=hints,
                menu_hints=base_profile.menu_hints or DEFAULT_MENU_HINTS,
                tips=list(base_profile.tips),
                combos=list(base_profile.combos),
            )

        fallback = self._store.get_profile(_FALLBACK_PROFILE_ID)
        hints = _apply_context(fallback.button_hints, fallback.menu_hints, None, context_mode)
        return ResolvedProfile(
            profile=fallback,
            controller_type=manual_controller_type or fallback.controller_type,
            matched_by=None,
            process_name=window.process_name,
            window_title=window.window_title,
            auto_mode=True,
            source="fallback",
            source_label=SOURCE_LABELS["fallback"],
            confidence=0.25,
            context_mode=context_mode,
            button_hints=hints,
            menu_hints=fallback.menu_hints or DEFAULT_MENU_HINTS,
            tips=list(fallback.tips),
            combos=list(fallback.combos),
        )
