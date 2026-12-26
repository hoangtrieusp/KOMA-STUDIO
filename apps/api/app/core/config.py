import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DUMMY_SECRET = "0" * 64


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: Literal["development", "staging", "production"] = "development"
    database_url: SecretStr = SecretStr("postgresql://postgres:dummy@127.0.0.1:6543/postgres")
    database_url_session: SecretStr | None = None
    supabase_url: str = "https://dummy.supabase.co"
    supabase_storage_bucket: str = "koma-products"
    pii_hmac_key: SecretStr = SecretStr(_DUMMY_SECRET)
    ip_hmac_key: SecretStr = SecretStr(_DUMMY_SECRET)
    admin_secret: SecretStr = SecretStr(_DUMMY_SECRET)
    jwt_secret: SecretStr | None = None
    jwt_access_ttl_minutes: int = 15
    jwt_refresh_ttl_days: int = 7
    app_base_url: str | None = None
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    allow_boot_without_models: bool = True
    model_artifacts_dir: Path = Path("../../local_artifacts")
    integrations_enabled: bool = False
    payment_mode: Literal["MOCK_GATEWAY", "PAYOS"] = "MOCK_GATEWAY"

    # Payment Gateway (payOS) & Transactional Email (Brevo HTTP API)
    payos_client_id: str | None = None
    payos_api_key: SecretStr | None = None
    payos_checksum_key: SecretStr | None = None
    payos_return_url: str | None = None
    payos_cancel_url: str | None = None
    brevo_api_key: SecretStr | None = None
    brevo_sender_email: str | None = None
    brevo_sender_name: str | None = "KOMA STUDIO"

    # AI Inference (M1 HF Space Proxy & Resilience)
    hf_space_m1_url: str | None = None
    hf_space_token: SecretStr | None = None
    hf_space_timeout_sec: float = 25.0
    hf_space_connect_timeout_sec: float = 5.0
    m1_max_image_bytes: int = 5 * 1024 * 1024
    ai_circuit_breaker_failures: int = 3
    ai_circuit_breaker_cooldown_sec: float = 60.0

    @field_validator("database_url", "database_url_session", mode="before")
    @classmethod
    def _normalize_dsn(cls, v: object) -> object:
        if isinstance(v, str) and v.startswith("postgresql+asyncpg://"):
            return v.replace("postgresql+asyncpg://", "postgresql://", 1)
        return v

    @model_validator(mode="after")
    def _validate_production_secrets(self) -> "Settings":
        if "*" in self.cors_origin_list:
            raise ValueError("CORS_ORIGINS cannot contain '*' when allow_credentials=True")
        if self.environment in ("staging", "production"):
            for field_name in ("pii_hmac_key", "ip_hmac_key", "admin_secret"):
                val = getattr(self, field_name).get_secret_value()
                if not val or val == _DUMMY_SECRET or len(val) < 32:
                    raise ValueError(
                        f"{field_name.upper()} must be a real >=32-char secret in production"
                    )
            jwt_val = self.jwt_secret.get_secret_value() if self.jwt_secret is not None else ""
            if not jwt_val or jwt_val == _DUMMY_SECRET or len(jwt_val) < 32:
                raise ValueError(
                    "JWT_SECRET must be explicitly set to a real >=32-char secret in production"
                )
            if jwt_val == self.admin_secret.get_secret_value():
                raise ValueError("JWT_SECRET must be distinct from ADMIN_SECRET in production")
        return self

    @property
    def effective_jwt_secret(self) -> str:
        if self.jwt_secret is not None and self.jwt_secret.get_secret_value():
            return self.jwt_secret.get_secret_value()
        return self.admin_secret.get_secret_value()

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def effective_web_origin(self) -> str:
        """Primary storefront origin (APP_BASE_URL > CORS_ORIGINS[0] > localhost)."""
        if self.app_base_url and self.app_base_url.strip():
            return self.app_base_url.strip().rstrip("/")
        if self.cors_origin_list:
            return self.cors_origin_list[0]
        return "http://localhost:3000"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    if os.environ.get("KOMA_OPENAPI_EXPORT") == "1":
        return Settings.model_construct()
    return Settings()
