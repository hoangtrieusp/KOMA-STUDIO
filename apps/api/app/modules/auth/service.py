"""Business logic service for auth module."""

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.config import get_settings
from app.core.deps import raise_api_error
from app.core.security import create_access_token, verify_password
from app.modules.auth.schemas import AuthUserResponse, ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


async def authenticate_user(
    pool: asyncpg.Pool,
    email: str,
    password: str,
) -> tuple[str, int, AuthUserResponse]:
    normalized_email = email.strip().lower()
    if not normalized_email or "@" not in normalized_email:
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Email hoặc mật khẩu không chính xác.")

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT u.id, u.email, u.password_hash, u.role, u.branch_id, u.token_version,
                   u.is_anonymized, w.code AS warehouse_code
            FROM public.users u
            LEFT JOIN public.warehouses w ON w.id = u.branch_id
            WHERE lower(u.email) = $1
            """,
            normalized_email,
        )

    if (
        row is None
        or row["is_anonymized"]
        or not verify_password(password, str(row["password_hash"]))
    ):
        raise_api_error(401, ErrorCode.UNAUTHORIZED, "Email hoặc mật khẩu không chính xác.")

    settings = get_settings()
    ttl_minutes = settings.jwt_access_ttl_minutes
    expires_in = ttl_minutes * 60
    role = UserRole(row["role"])
    token = create_access_token(
        user_id=row["id"],
        role=role.value,
        branch_id=row["branch_id"],
        token_version=int(row["token_version"]),
        secret=settings.effective_jwt_secret,
        ttl_minutes=ttl_minutes,
    )
    user = AuthUserResponse(
        user_id=row["id"],
        email=row["email"],
        role=role,
        branch_id=row["branch_id"],
        warehouse_code=row.get("warehouse_code"),
    )
    return token, expires_in, user
