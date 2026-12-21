from uuid import UUID

from koma_contracts import UserRole, VndAmount
from pydantic import BaseModel, Field


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=1, max_length=256)


class AuthUserResponse(BaseModel):
    user_id: UUID
    email: str
    role: UserRole
    branch_id: UUID | None = None
    warehouse_code: str | None = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: AuthUserResponse


class LogoutResponse(BaseModel):
    ok: bool = True
