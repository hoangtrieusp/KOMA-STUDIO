import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: SecretStr = SecretStr("postgresql://postgres:dummy@127.0.0.1:6543/postgres")
    database_url_session: SecretStr | None = None
    supabase_url: str = "https://dummy.supabase.co"
    supabase_storage_bucket: str = "koma-products"
    pii_hmac_key: SecretStr = SecretStr("0" * 64)
    ip_hmac_key: SecretStr = SecretStr("0" * 64)
    admin_secret: SecretStr = SecretStr("0" * 64)
    cors_origins: str = "http://localhost:3000"
    allow_boot_without_models: bool = True
    model_artifacts_dir: Path = Path("../../local_artifacts")
    integrations_enabled: bool = False
    payment_mode: Literal["MOCK_GATEWAY", "PAYOS"] = "MOCK_GATEWAY"

    @field_validator("database_url", "database_url_session", mode="before")
    @classmethod
    def _normalize_dsn(cls, v: object) -> object:
        if isinstance(v, str) and v.startswith("postgresql+asyncpg://"):
            return v.replace("postgresql+asyncpg://", "postgresql://", 1)
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    if os.environ.get("KOMA_OPENAPI_EXPORT") == "1":
        return Settings.model_construct()
    return Settings()
