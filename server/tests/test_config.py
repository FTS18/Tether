import pytest
from pydantic import ValidationError

from app.config import Settings


def test_default_settings_valid() -> None:
    settings = Settings()
    assert settings.port == 8765
    assert settings.max_players == 4
    assert settings.cors_origins == ["*"]


def test_custom_cors_origins_split_and_trimmed() -> None:
    settings = Settings(allowed_origins=" http://localhost:5173 , http://192.168.1.5:8765 ")
    assert settings.cors_origins == [
        "http://localhost:5173",
        "http://192.168.1.5:8765",
    ]


def test_rejects_empty_host() -> None:
    with pytest.raises(ValidationError):
        Settings(host="   ")
