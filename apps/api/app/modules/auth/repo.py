"""SQL access for the auth module. No business rules here."""

from datetime import datetime
from uuid import UUID

import asyncpg

_USER_COLS = "id, email, full_name, role, branch_id, token_version, is_anonymized"


async def create_user(
    conn: asyncpg.Connection, email: str, password_hash: str, full_name: str
) -> asyncpg.Record | None:
    """Insert a CUSTOMER (DB default role). Returns None when the email already exists
    (covers both UNIQUE(email) and the uq_users_lower_email index from migration 008)."""
    return await conn.fetchrow(
        f"""
        INSERT INTO public.users (email, password_hash, full_name)
        VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING
        RETURNING {_USER_COLS}
        """,
        email,
        password_hash,
        full_name,
    )


async def insert_consent(
    conn: asyncpg.Connection, user_id: UUID, purpose: str, granted: bool, ip_hmac: str
) -> None:
    await conn.execute(
        """
        INSERT INTO public.consent_logs (user_id, purpose, granted, ip_hmac)
        VALUES ($1, $2, $3, $4)
        """,
        user_id,
        purpose,
        granted,
        ip_hmac,
    )


async def get_user_by_email(conn: asyncpg.Connection, email: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        f"SELECT {_USER_COLS}, password_hash FROM public.users WHERE lower(email) = $1",
        email,
    )


async def get_user_by_id(conn: asyncpg.Connection, user_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        f"SELECT {_USER_COLS}, password_hash FROM public.users WHERE id = $1",
        user_id,
    )


async def insert_refresh_token(
    conn: asyncpg.Connection, user_id: UUID, token_hash: str, expires_at: datetime
) -> None:
    await conn.execute(
        """
        INSERT INTO public.refresh_tokens (user_id, token_hash, expires_at)
        VALUES ($1, $2, $3)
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