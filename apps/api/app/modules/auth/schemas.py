"""Pydantic schemas for the auth module."""

from uuid import UUID

from koma_contracts import UserRole, VndAmount
from pydantic import BaseModel, Field, field_validator

_EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254, pattern=_EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    # PDPL (Luật 91/2025): consent must be an explicit action, never pre-ticked.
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


class LoginRequest(BaseModel):
    email: str = Field(max_length=254, pattern=_EMAIL_PATTERN)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, v: object) -> object:
        return v.strip().lower() if isinstance(v, str) else v


class AnonymizeRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class UserPublic(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: UserRole
    branch_id: UUID | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserPublic


class MessageResponse(BaseModel):
    message: str