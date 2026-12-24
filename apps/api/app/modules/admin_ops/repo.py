"""Database repository for admin_ops module (asyncpg :6543, statement_cache_size=0)."""

from uuid import UUID

import asyncpg

_ALERT_FILTER = """
    WHERE ($1::text IS NULL OR status = $1::text)
      AND ($2::text IS NULL OR severity = $2::text)
      AND ($3::uuid IS NULL OR warehouse_id = $3::uuid)
"""


async def count_alerts(
    conn: asyncpg.Connection,
    status: str | None,
    severity: str | None,
    warehouse_id: UUID | None,
) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.anomaly_alerts" + _ALERT_FILTER,
        status,
        severity,
        warehouse_id,
    )
    return int(value or 0)


async def list_alerts(
    conn: asyncpg.Connection,
    status: str | None,
    severity: str | None,
    warehouse_id: UUID | None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        "SELECT id, entity_type, entity_id, warehouse_id, anomaly_type, severity, "
        "score, status, model_version, scored_at, explanation_json "
        "FROM public.anomaly_alerts"
        + _ALERT_FILTER
        + "ORDER BY scored_at DESC, id DESC LIMIT $4 OFFSET $5",
        status,
        severity,
        warehouse_id,
        limit,
        offset,
    )


async def lock_alert(conn: asyncpg.Connection, alert_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT warehouse_id, status FROM public.anomaly_alerts WHERE id = $1 FOR UPDATE",
        alert_id,
    )


async def set_alert_status(
    conn: asyncpg.Connection, alert_id: UUID, status: str, reviewer_id: UUID
) -> asyncpg.Record:
    return await conn.fetchrow(
        "UPDATE public.anomaly_alerts "
        "SET status = $1, reviewed_by = $2, reviewed_at = NOW() "
        "WHERE id = $3 RETURNING id, status, reviewed_by, reviewed_at, anomaly_type",
        status,
        reviewer_id,
        alert_id,
    )


async def qc_alerts(
    conn: asyncpg.Connection, level: str | None, limit: int
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT q.product_id, p.name AS product_name, q.aspect_key,
               q.n_active, q.n_neg, q.n_neu, q.n_pos, q.eb_neg_rate,
               q.qc_alert_level, q.updated_at
        FROM public.product_aspect_qc_summary q
        LEFT JOIN public.products p ON p.id = q.product_id
        WHERE q.qc_alert_level <> 'OK'
          AND ($1::text IS NULL OR q.qc_alert_level = $1::text)
        ORDER BY q.eb_neg_rate DESC, q.product_id ASC
        LIMIT $2
        """,
        level,
        limit,
    )


async def count_audit_events(conn: asyncpg.Connection, action: str | None) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.audit_events WHERE ($1::text IS NULL OR action = $1::text)",
        action,
    )
    return int(value or 0)


async def list_audit_events(
    conn: asyncpg.Connection, action: str | None, limit: int, offset: int
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT id, actor_id, action, entity_type, entity_id, payload,
               prev_hash, event_hash, created_at
        FROM public.audit_events
        WHERE ($1::text IS NULL OR action = $1::text)
        ORDER BY created_at DESC, id DESC
        LIMIT $2 OFFSET $3
        """,
        action,
        limit,
        offset,
    )


async def insert_voucher(
    conn: asyncpg.Connection,
    *,
    code: str,
    discount_type: str,
    discount_value: int,
    min_order_vnd: int,
    start_at: object,
    end_at: object,
    usage_limit: int | None,
    per_user_limit: int,
    max_discount_vnd: int | None,
) -> asyncpg.Record | None:
    """Return None when the code is already taken."""
    return await conn.fetchrow(
        """
        INSERT INTO public.vouchers (
            code, discount_type, discount_value, min_order_vnd,
            start_at, end_at, usage_limit, per_user_limit, max_discount_vnd
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (code) DO NOTHING
        RETURNING id, code, discount_type, discount_value
        """,
        code,
        discount_type,
        discount_value,
        min_order_vnd,
        start_at,
        end_at,
        usage_limit,
        per_user_limit,
        max_discount_vnd,
    )


async def insert_affiliate(
    conn: asyncpg.Connection,
    *,
    code: str,
    display_name: str,
    user_id: UUID | None,
    commission_rate_bps: int,
) -> asyncpg.Record | None:
    """Return None when the code is already taken."""
    return await conn.fetchrow(
        """
        INSERT INTO public.affiliate_partners (
            code, display_name, user_id, commission_rate_bps
        ) VALUES ($1, $2, $3, $4)
        ON CONFLICT (code) DO NOTHING
        RETURNING id, code, display_name, commission_rate_bps, status
        """,
        code,
        display_name,
        user_id,
        commission_rate_bps,
    )