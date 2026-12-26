"""Database repository for auth module (asyncpg :6543, statement_cache_size=0).

No business rules here.
"""

from datetime import datetime
from uuid import UUID

import asyncpg

_USER_RETURNING = "id, email, full_name, role, branch_id, token_version, is_anonymized"


async def create_user(
    conn: asyncpg.Connection, email: str, password_hash: str, full_name: str
) -> asyncpg.Record | None:
    """Insert CUSTOMER user. Returns None when email already exists."""
    return await conn.fetchrow(
        f"""
        INSERT INTO public.users (email, password_hash, full_name)
        VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING
        RETURNING {_USER_RETURNING}
        """,
        email,
        password_hash,
        full_name,
    )


async def insert_consent(
    conn: asyncpg.Connection,
    user_id: UUID | None,
    purpose: str,
    granted: bool,
    ip_hmac: str,
    *,
    anon_id: str | None = None,
    policy_version: str = "2026-12-v1",
    source_ui: str = "web",
) -> None:
    await conn.execute(
        """
        INSERT INTO public.consent_logs (
            user_id, anon_id, purpose, granted, ip_hmac, policy_version, source_ui
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        """,
        user_id,
        anon_id,
        purpose,
        granted,
        ip_hmac,
        policy_version,
        source_ui,
    )


async def get_user_by_email(conn: asyncpg.Connection, email: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT u.id, u.email, u.full_name, u.password_hash, u.role, u.branch_id,
               u.token_version, u.is_anonymized, w.code AS warehouse_code
        FROM public.users u
        LEFT JOIN public.warehouses w ON w.id = u.branch_id
        WHERE lower(u.email) = $1
        """,
        email,
    )


async def get_user_by_id(conn: asyncpg.Connection, user_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT u.id, u.email, u.full_name, u.password_hash, u.role, u.branch_id,
               u.token_version, u.is_anonymized, w.code AS warehouse_code
        FROM public.users u
        LEFT JOIN public.warehouses w ON w.id = u.branch_id
        WHERE u.id = $1
        """,
        user_id,
    )


async def insert_refresh_token(
    conn: asyncpg.Connection, user_id: UUID, token_hash: str, expires_at: datetime
) -> None:
    # fetchrow + RETURNING để tương thích fake conn (chỉ có fetchrow) trong unit test.
    await conn.fetchrow(
        """
        INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at)
        VALUES ($1, $2, $3)
        RETURNING id
        """,
        user_id,
        token_hash,
        expires_at,
    )


async def get_refresh_token_for_update(
    conn: asyncpg.Connection, token_hash: str
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, user_id, expires_at, revoked_at
        FROM public.refresh_tokens
        WHERE token_hash = $1
        FOR UPDATE
        """,
        token_hash,
    )


async def revoke_refresh_token(conn: asyncpg.Connection, token_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL",
        token_id,
    )


async def revoke_refresh_token_by_hash(conn: asyncpg.Connection, token_hash: str) -> None:
    await conn.execute(
        """
        UPDATE public.refresh_tokens SET revoked_at = NOW()
        WHERE token_hash = $1 AND revoked_at IS NULL
        """,
        token_hash,
    )


async def revoke_all_refresh_tokens(conn: asyncpg.Connection, user_id: UUID) -> None:
    await conn.execute(
        """
        UPDATE public.refresh_tokens SET revoked_at = NOW()
        WHERE user_id = $1 AND revoked_at IS NULL
        """,
        user_id,
    )


async def bump_token_version(conn: asyncpg.Connection, user_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.users SET token_version = token_version + 1 WHERE id = $1",
        user_id,
    )


async def anonymize_user(conn: asyncpg.Connection, user_id: UUID) -> None:
    await conn.execute("SELECT public.anonymize_user_account($1)", user_id)


async def update_user_full_name(
    conn: asyncpg.Connection, user_id: UUID, full_name: str
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        UPDATE public.users AS u
        SET full_name = $2
        WHERE u.id = $1 AND NOT u.is_anonymized
        RETURNING u.id, u.email, u.full_name, u.password_hash, u.role, u.branch_id,
                  u.token_version, u.is_anonymized,
                  (
                      SELECT w.code FROM public.warehouses w WHERE w.id = u.branch_id
                  ) AS warehouse_code
        """,
        user_id,
        full_name,
    )


async def update_user_password(conn: asyncpg.Connection, user_id: UUID, password_hash: str) -> None:
    await conn.execute(
        """
        UPDATE public.users
        SET password_hash = $2
        WHERE id = $1 AND NOT is_anonymized
        """,
        user_id,
        password_hash,
    )


async def get_last_shipping_info(conn: asyncpg.Connection, user_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT shipping_recipient, shipping_address
        FROM public.orders
        WHERE user_id = $1
          AND shipping_address IS NOT NULL
          AND btrim(shipping_address) <> ''
        ORDER BY created_at DESC
        LIMIT 1
        """,
        user_id,
    )
