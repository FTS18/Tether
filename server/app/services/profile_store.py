import json
import logging
import threading
import uuid
from pathlib import Path

from app.core.errors import ProfileNotFoundError
from app.domain.profiles import ControllerProfile, CreateBindingRequest, GameBinding

logger = logging.getLogger(__name__)

_DEFAULT_PROFILES_PATH = Path(__file__).resolve().parent.parent / "data" / "default_profiles.json"
_BINDINGS_FILENAME = "user_bindings.json"


class ProfileStore:
    def __init__(self, data_dir: Path, defaults_path: Path | None = None) -> None:
        self._lock = threading.RLock()
        self._data_dir = data_dir
        self._bindings_path = data_dir / _BINDINGS_FILENAME
        self._defaults_path = defaults_path or _DEFAULT_PROFILES_PATH
        self._profiles: dict[str, ControllerProfile] = {}
        self._bindings: list[GameBinding] = []
        self._load()

    def _load(self) -> None:
        raw_profiles = json.loads(self._defaults_path.read_text(encoding="utf-8"))
        for entry in raw_profiles:
            profile = ControllerProfile.model_validate(entry)
            self._profiles[profile.id] = profile

        self._data_dir.mkdir(parents=True, exist_ok=True)
        if not self._bindings_path.exists():
            return

        try:
            raw_bindings = json.loads(self._bindings_path.read_text(encoding="utf-8"))
            if isinstance(raw_bindings, list):
                self._bindings = [GameBinding.model_validate(item) for item in raw_bindings]
        except Exception as exc:
            logger.warning("Failed to parse %s: %s", self._bindings_path, exc)
            self._bindings = []

    def _persist_bindings(self) -> None:
        tmp_path = self._bindings_path.with_suffix(".tmp")
        payload = [b.model_dump(by_alias=True) for b in self._bindings]
        tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp_path.replace(self._bindings_path)

    def list_profiles(self) -> list[ControllerProfile]:
        with self._lock:
            return list(self._profiles.values())

    def get_profile(self, profile_id: str) -> ControllerProfile:
        with self._lock:
            profile = self._profiles.get(profile_id)
            if profile is None:
                raise ProfileNotFoundError(f"Profile '{profile_id}' not found.")
            return profile

    def list_bindings(self) -> list[GameBinding]:
        with self._lock:
            return list(self._bindings)

    def upsert_binding(self, request: CreateBindingRequest) -> GameBinding:
        with self._lock:
            if request.profile_id not in self._profiles:
                raise ProfileNotFoundError(f"Profile '{request.profile_id}' not found.")

            normalized = request.pattern.strip().lower()
            for idx, existing in enumerate(self._bindings):
                if existing.pattern.lower() == normalized:
                    updated = GameBinding(
                        id=existing.id,
                        pattern=request.pattern.strip(),
                        profile_id=request.profile_id,
                        controller_type=request.controller_type,
                        label=request.label.strip() or request.pattern.strip(),
                        button_hints=request.button_hints,
                        menu_hints=request.menu_hints,
                        tips=request.tips,
                        combos=request.combos,
                        pending_macros=request.pending_macros,
                        source=request.source,
                        confidence=request.confidence,
                    )
                    self._bindings[idx] = updated
                    self._persist_bindings()
                    return updated

            created = GameBinding(
                id=uuid.uuid4().hex[:10],
                pattern=request.pattern.strip(),
                profile_id=request.profile_id,
                controller_type=request.controller_type,
                label=request.label.strip() or request.pattern.strip(),
                button_hints=request.button_hints,
                menu_hints=request.menu_hints,
                tips=request.tips,
                combos=request.combos,
                pending_macros=request.pending_macros,
                source=request.source,
                confidence=request.confidence,
            )
            self._bindings.append(created)
            self._persist_bindings()
            return created

    def delete_binding(self, binding_id: str) -> bool:
        with self._lock:
            before = len(self._bindings)
            self._bindings = [b for b in self._bindings if b.id != binding_id]
            if len(self._bindings) == before:
                return False
            self._persist_bindings()
            return True
