"""Database repository for payments module (asyncpg :6543, statement_cache_size=0)."""

from datetime import datetime
from uuid import UUID

import asyncpg

_ORDER_SQL = """
    SELECT o.id, o.order_code, o.user_id, o.warehouse_id, o.status, o.payment_status,
           o.total_vnd, o.paid_at, o.receipt_signature, u.email
    FROM public.orders o
    LEFT JOIN public.users u ON u.id = o.user_id
    WHERE o.id = $1
"""


async def get_order(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(_ORDER_SQL, order_id)


async def lock_order(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(_ORDER_SQL + " FOR UPDATE OF o", order_id)


# ------------------------------------------------------------- attempts
_ATTEMPT_COLS = (
    "id, order_id, provider, payos_order_code, idempotency_key, amount_vnd, status, "
    "provider_tx_id, checkout_url, qr_code, expires_at, created_at"
)


async def get_attempt_by_key(
    conn: asyncpg.Connection, provider: str, key: str
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        f"SELECT {_ATTEMPT_COLS} FROM public.payment_attempts "
        "WHERE provider = $1 AND idempotency_key = $2",
        provider,
        key,
    )


async def get_attempt_by_code(conn: asyncpg.Connection, code: int) -> asyncpg.Record | None:
    return await conn.fetchrow(
        f"SELECT {_ATTEMPT_COLS} FROM public.payment_attempts WHERE payos_order_code = $1", code
    )


async def get_live_attempt(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    """PENDING and unexpired, or INITIATED within the last minute (gateway call in flight)."""
    return await conn.fetchrow(
        f"""
        SELECT {_ATTEMPT_COLS} FROM public.payment_attempts
        WHERE order_id = $1 AND provider = 'PAYOS'
          AND ((status = 'PENDING' AND expires_at > NOW())
            OR (status = 'INITIATED' AND created_at > NOW() - INTERVAL '1 minute'))
        ORDER BY created_at DESC LIMIT 1
        """,
        order_id,
    )


async def get_latest_payos_attempt(
    conn: asyncpg.Connection, order_id: UUID
) -> asyncpg.Record | None:
    """Latest PAYOS attempt for an order (used for PENDING_PAYMENT gateway reconciliation)."""
    return await conn.fetchrow(
        f"""
        SELECT {_ATTEMPT_COLS} FROM public.payment_attempts
        WHERE order_id = $1 AND provider = 'PAYOS' AND payos_order_code IS NOT NULL
        ORDER BY created_at DESC LIMIT 1
        """,
        order_id,
    )


async def latest_attempt_status(conn: asyncpg.Connection, order_id: UUID) -> str | None:
    return await conn.fetchval(
        "SELECT status FROM public.payment_attempts WHERE order_id = $1 "
        "ORDER BY (status = 'SUCCEEDED') DESC, created_at DESC LIMIT 1",
        order_id,
    )


async def insert_attempt(
    conn: asyncpg.Connection,
    *,
    order_id: UUID,
    provider: str,
    payos_order_code: int | None,
    idempotency_key: str,
    amount_vnd: int,
    status: str,
    expires_at: datetime | None,
) -> UUID:
    return await conn.fetchval(
        """
        INSERT INTO public.payment_attempts
            (order_id, provider, payos_order_code, idempotency_key, amount_vnd, status, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
        """,
        order_id,
        provider,
        payos_order_code,
        idempotency_key,
        amount_vnd,
        status,
        expires_at,
    )


async def set_attempt_link(
    conn: asyncpg.Connection,
    attempt_id: UUID,
    link_id: str,
    *,
    checkout_url: str,
    qr_code: str | None = None,
) -> None:
    # Guarded: a very fast webhook may already have marked it SUCCEEDED.
    await conn.execute(
        "UPDATE public.payment_attempts SET provider_tx_id = $2, checkout_url = $3, qr_code = $4, "
        "status = CASE WHEN status = 'INITIATED' THEN 'PENDING' ELSE status END, "
        "updated_at = NOW() WHERE id = $1",
        attempt_id,
        link_id,
        checkout_url,
        qr_code,
    )


async def mark_attempt_failed(conn: asyncpg.Connection, attempt_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.payment_attempts SET status = 'FAILED', updated_at = NOW() "
        "WHERE id = $1 AND status = 'INITIATED'",
        attempt_id,
    )


async def mark_attempt_cancelled(conn: asyncpg.Connection, attempt_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.payment_attempts SET status = 'CANCELLED', updated_at = NOW() "
        "WHERE id = $1 AND status IN ('INITIATED', 'PENDING')",
        attempt_id,
    )


async def mark_attempt_succeeded(conn: asyncpg.Connection, attempt_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.payment_attempts SET status = 'SUCCEEDED', paid_at = NOW(), "
        "updated_at = NOW() WHERE id = $1",
        attempt_id,
    )


# ------------------------------------------------------- reservations
async def reservation_coverage(conn: asyncpg.Connection, order_id: UUID) -> tuple[int, int, int]:
    """Lock reservations; return (row_count, active_unexpired_qty, ordered_qty)."""
    rows = await conn.fetch(
        """
        SELECT qty, (status = 'ACTIVE' AND expires_at > NOW()) AS usable
        FROM public.stock_reservations
        WHERE order_id = $1
        ORDER BY variant_id, warehouse_id, id
        FOR UPDATE
        """,
        order_id,
    )
    ordered = await conn.fetchval(
        "SELECT COALESCE(SUM(qty), 0) FROM public.order_items WHERE order_id = $1", order_id
    )
    return len(rows), sum(r["qty"] for r in rows if r["usable"]), int(ordered)


async def commit_reservations(conn: asyncpg.Connection, order_id: UUID) -> None:
    await conn.fetchval("SELECT public.commit_order_reservations_atomic($1)", order_id)


# ------------------------------------------------------------- orders
async def mark_order_paid(conn: asyncpg.Connection, order_id: UUID, status: str) -> None:
    await conn.execute(
        "UPDATE public.orders SET status = $2, payment_status = 'PAID', paid_at = NOW(), "
        "updated_at = NOW() WHERE id = $1",
        order_id,
        status,
    )


async def set_payment_status(conn: asyncpg.Connection, order_id: UUID, payment_status: str) -> None:
    await conn.execute(
        "UPDATE public.orders SET payment_status = $2, updated_at = NOW() WHERE id = $1",
        order_id,
        payment_status,
    )


# ------------------------------------------------------------- ledger
async def insert_ledger(
    conn: asyncpg.Connection,
    *,
    order_id: UUID,
    attempt_id: UUID | None,
    entry_type: str,
    signed_amount_vnd: int,
) -> None:
    await conn.execute(
        "INSERT INTO public.payment_ledger (order_id, attempt_id, entry_type, signed_amount_vnd) "
        "VALUES ($1, $2, $3, $4)",
        order_id,
        attempt_id,
        entry_type,
        signed_amount_vnd,
    )


async def ledger_totals(conn: asyncpg.Connection, order_id: UUID) -> tuple[int, int]:
    """Return (captured_vnd, refunded_vnd) as non-negative integers."""
    row = await conn.fetchrow(
        """
        SELECT COALESCE(SUM(signed_amount_vnd) FILTER (WHERE entry_type = 'CAPTURE'), 0) AS c,
               COALESCE(-SUM(signed_amount_vnd) FILTER (WHERE entry_type = 'REFUND'), 0) AS r
        FROM public.payment_ledger WHERE order_id = $1
        """,
        order_id,
    )
    assert row is not None
    return int(row["c"]), int(row["r"])


async def completed_return_total(conn: asyncpg.Connection, order_id: UUID) -> int:
    return int(
        await conn.fetchval(
            "SELECT COALESCE(SUM(refund_vnd), 0) FROM public.returns_exchanges "
            "WHERE order_id = $1 AND status = 'COMPLETED'",
            order_id,
        )
    )


# -------------------------------------------------------------- audit
async def lock_audit_chain(conn: asyncpg.Connection) -> str:
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext('public.audit_events_chain'))")
    prev = await conn.fetchval(
        "SELECT event_hash FROM public.audit_events ORDER BY created_at DESC, id DESC LIMIT 1"
    )
    return prev or "0" * 64


async def insert_audit(
    conn: asyncpg.Connection,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID | None,
    payload_json: str,
    prev_hash: str,
    event_hash: str,
) -> None:
    await conn.execute(
        "INSERT INTO public.audit_events "
        "(action, entity_type, entity_id, payload, prev_hash, event_hash) "
        "VALUES ($1, $2, $3, $4::jsonb, $5, $6)",
        action,
        entity_type,
        entity_id,
        payload_json,
        prev_hash,
        event_hash,
    )