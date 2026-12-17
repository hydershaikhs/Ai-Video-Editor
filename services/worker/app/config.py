from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def default_data_dir() -> Path:
    env_dir = os.environ.get("HYDER_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    # Repo root: services/worker/app/config.py -> parents[3]
    repo_root = Path(__file__).resolve().parents[3]
    return repo_root / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[1] / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    worker_host: str = Field(default="127.0.0.1", alias="WORKER_HOST")
    worker_port: int = Field(default=8742, alias="WORKER_PORT")
    data_dir: Path = Field(default_factory=default_data_dir)
    allowed_origins_raw: str = Field(
        default=(
            "http://localhost:3000,http://127.0.0.1:3000,"
            "http://tauri.localhost,https://tauri.localhost,tauri://localhost,"
            "https://hyder-ai-agent.vercel.app"
        ),
        alias="WORKER_ALLOWED_ORIGINS",
    )
    bootstrap_secret: str = Field(default="", alias="WORKER_BOOTSTRAP_SECRET")
    pairing_code_ttl_seconds: int = Field(default=300, alias="PAIRING_CODE_TTL_SECONDS")
    session_token_ttl_seconds: int = Field(default=1800, alias="SESSION_TOKEN_TTL_SECONDS")
    max_upload_bytes: int = Field(default=524_288_000, alias="MAX_UPLOAD_BYTES")

    ollama_base_url: str = Field(default="http://127.0.0.1:11434", alias="OLLAMA_BASE_URL")
    ollama_model: str = Field(default="qwen2.5:7b-instruct", alias="OLLAMA_MODEL")
    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY")
    groq_api_key: str = Field(default="", alias="GROQ_API_KEY")
    openrouter_api_key: str = Field(default="", alias="OPENROUTER_API_KEY")

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins_raw.split(",") if o.strip()]

    @property
    def db_path(self) -> Path:
        return self.data_dir / "hyder_agent.db"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
