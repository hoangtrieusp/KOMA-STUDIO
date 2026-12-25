"""Pydantic schemas for the auth module."""

from uuid import UUID

from koma_contracts import UserRole, VndAmount
from pydantic import BaseModel, Field, field_validator

_EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
_SPECIAL_CHARS = frozenset("!@#$%^&*()_+-=[]{};':\",./<>?\\|`~")


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254, pattern=_EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    # Luật 91/2025: consent là hành động chủ động, không được pre-tick.
    consent_privacy: bool
    consent_marketing: bool = False

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, v: object) -> object:
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("full_name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("full_name must not be blank")
        return v

    @field_validator("consent_privacy")
    @classmethod
    def _privacy_required(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Privacy consent is required to create an account")
        return v

    @field_validator("password")
    @classmethod
    def _password_strength(cls, v: str) -> str:
        if not any(c.isupper() for c in v):
            raise ValueError("Mật khẩu phải chứa ít nhất một chữ cái viết hoa")
        if not any(c in _SPECIAL_CHARS for c in v):
            raise ValueError("Mật khẩu phải chứa ít nhất một ký tự đặc biệt")
        return v


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=1, max_length=256)


class AnonymizeRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class AuthUserResponse(BaseModel):
    user_id: UUID
    email: str
    full_name: str | None = None
    role: UserRole
    branch_id: UUID | None = None
    warehouse_code: str | None = None
    last_shipping_recipient: str | None = None
    last_shipping_address: str | None = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: AuthUserResponse


class LogoutResponse(BaseModel):
    ok: bool = True


class MessageResponse(BaseModel):
    message: str
