from collections.abc import Awaitable, Callable
from typing import Annotated, NoReturn
from uuid import UUID

import asyncpg
from fastapi import Depends, Header, HTTPException, Request
from koma_contracts import ErrorCode, UserRole
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.security import (
    compute_ip_hmac,
    decode_access_token,
    verify_constant_time,
)


class CurrentUser(BaseModel):
    user_id: UUID
    email: str
    full_name: str | None = None
    role: UserRole
    branch_id: UUID | None = None
    warehouse_code: str | None = None
    token_version: int = 1


def raise_api_error(
    status_code: int,
    code: ErrorCode,
    message: str,
    *,
    retry_after_sec: int | None = None,
) -> NoReturn:
    detail: dict[str, object] = {"code": code.value, "message": message}
    if retry_after_sec is not None:
        detail["retry_after_sec"] = retry_after_sec
    raise HTTPException(status_code=status_code, detail=detail)


def get_request_id(request: Request) -> str:
    return str(getattr(request.state, "request_id", "-"))


def get_db_pool(request: Request) -> asyncpg.Pool:
    pool: asyncpg.Pool | None = getattr(request.app.state, "pool", None)
    if pool is None:
        raise_api_error(
            503,
            ErrorCode.SERVICE_UNAVAILABLE,
            "Database connection pool is not available",
        )
    return pool


def get_client_ip_hmac(request: Request) -> str:
    settings = get_settings()
    forwarded = request.headers.get("x-forwarded-for")
    raw_ip = (
        forwarded.split(",")[0].strip()
        if forwarded
        else (request.client.host if request.client else "127.0.0.1")
    )
    try:
        return compute_ip_hmac(raw_ip, settings.ip_hmac_key.get_secret_value())
    except ValueError:
        return compute_ip_hmac("127.0.0.1", settings.ip_hmac_key.get_secret_value())


async def require_admin_secret(
    x_admin_secret: str | None = Header(default=None, alias="X-Admin-Secret"),
) -> None:
    settings = get_settings()
    if not verify_constant_time(x_admin_secret, settings.admin_secret.get_secret_value()):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid or missing X-Admin-Secret")


def _extract_bearer_or_cookie(request: Request) -> str | None:
    auth_header = request.headers.get("authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    cookie_token = request.cookies.get("koma_access_token")
    return cookie_token.strip() if cookie_token else None


async def get_current_user(
    request: Request,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> CurrentUser:
    token = _extract_bearer_or_cookie(request)
    if not token:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Authentication required")

    settings = get_settings()
    payload = decode_access_token(token, settings.effective_jwt_secret)
    if payload is None:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Invalid or expired access token")

    try:
        user_id = UUID(str(payload["sub"]))
        token_version = int(payload.get("tv", 0))
    except (ValueError, TypeError):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Malformed access token payload")

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT u.id, u.email, u.full_name, u.role, u.branch_id, u.token_version,
                   u.is_anonymized, w.code AS warehouse_code
            FROM public.users u
            LEFT JOIN public.warehouses w ON w.id = u.branch_id
            WHERE u.id = $1
            """,
            user_id,
        )

    if row is None or row["is_anonymized"] or int(row["token_version"]) != token_version:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Session revoked or account inactive")

    return CurrentUser(
        user_id=row["id"],
        email=row["email"],
        full_name=row.get("full_name"),
        role=UserRole(row["role"]),
        branch_id=row["branch_id"],
        warehouse_code=row.get("warehouse_code"),
        token_version=int(row["token_version"]),
    )


def require_roles(*allowed_roles: UserRole) -> Callable[..., Awaitable[CurrentUser]]:
    async def _guard(
        user: Annotated[CurrentUser, Depends(get_current_user)],
    ) -> CurrentUser:
        if user.role not in allowed_roles:
            raise_api_error(403, ErrorCode.FORBIDDEN, "Insufficient permissions for this resource")
        return user

    return _guard


def enforce_branch_scope(user: CurrentUser, target_branch_id: UUID) -> None:
    if user.role == UserRole.SUPER_ADMIN:
        return
    if user.branch_id is None or user.branch_id != target_branch_id:
        raise_api_error(
            403,
            ErrorCode.FORBIDDEN_BRANCH_SCOPE,
            "Access restricted to assigned store branch",
        )
