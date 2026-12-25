from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DriverMode = Literal["auto", "vigem", "noop"]
StreamEncoderMode = Literal["auto", "nvenc", "x264"]
VisionProviderMode = Literal["none", "gemini", "openai", "ollama"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = Field(default="0.0.0.0")
    port: int = Field(default=8765, ge=1024, le=65535)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    allowed_origins: str = Field(default="*")
    max_players: int = Field(default=4, ge=1, le=4)
    heartbeat_timeout_seconds: float = Field(default=12.0, ge=3.0, le=120.0)
    window_poll_interval_seconds: float = Field(default=1.0, ge=0.25, le=10.0)
    driver_mode: DriverMode = "auto"
    data_dir: Path = Field(default=Path("./data"))
    static_dir: Path = Field(default=Path("../client/dist"))
    tls_cert_file: Path | None = Field(default=None)
    tls_key_file: Path | None = Field(default=None)

    stream_enabled: bool = Field(default=True)
    stream_width: int = Field(default=1280, ge=640, le=1920)
    stream_fps: int = Field(default=30, ge=15, le=60)
    stream_bitrate_kbps: int = Field(default=3500, ge=800, le=16000)
    stream_encoder: StreamEncoderMode = "auto"
    stream_output_index: int = Field(default=0, ge=0, le=8)
    stream_max_viewers: int = Field(default=4, ge=1, le=8)
    audio_enabled: bool = Field(default=True)
    join_pin: str = Field(default="", max_length=12)

    auto_lookup_enabled: bool = Field(default=True)
    auto_lookup_timeout_seconds: float = Field(default=6.0, ge=2.0, le=20.0)
    ocr_enabled: bool = Field(default=True)
    prompt_watcher_enabled: bool = Field(default=False)
    prompt_watcher_interval_seconds: float = Field(default=1.4, ge=0.8, le=5.0)
    vision_api_provider: VisionProviderMode = "none"
    tether_gemini_api_key: str = Field(default="")
    tether_openai_api_key: str = Field(default="")
    tether_ollama_url: str = Field(default="http://127.0.0.1:11434")
    tether_ollama_model: str = Field(default="llava")

    @field_validator("host")
    @classmethod
    def validate_host(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("HOST must not be empty")
        return stripped

    @property
    def tls_enabled(self) -> bool:
        return bool(
            self.tls_cert_file
            and self.tls_key_file
            and self.tls_cert_file.is_file()
            and self.tls_key_file.is_file()
        )

    @property
    def cors_origins(self) -> list[str]:
        raw = self.allowed_origins.strip()
        if raw == "*":
            return ["*"]
        return [item.strip() for item in raw.split(",") if item.strip()]
