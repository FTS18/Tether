from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def tmp_data_dir(tmp_path: Path) -> Path:
    data = tmp_path / "data"
    data.mkdir()
    return data


@pytest.fixture
def test_settings(tmp_data_dir: Path, tmp_path: Path) -> Settings:
    return Settings(
        driver_mode="noop",
        data_dir=tmp_data_dir,
        static_dir=tmp_path / "no-static",
        heartbeat_timeout_seconds=10.0,
        window_poll_interval_seconds=10.0,
    )


@pytest.fixture
def client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    with TestClient(app) as test_client:
        yield test_client
