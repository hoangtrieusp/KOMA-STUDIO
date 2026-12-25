"""Database repository for reviews_cms module (asyncpg :6543, statement_cache_size=0)."""

from uuid import UUID

import asyncpg


async def product_is_active(conn: asyncpg.Connection, product_id: UUID) -> bool:
    return bool(
        await conn.fetchval(
            "SELECT 1 FROM public.products WHERE id = $1 AND is_active = TRUE", product_id
        )
    )


async def count_reviews(conn: asyncpg.Connection, product_id: UUID) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.product_reviews WHERE product_id = $1 AND is_approved = TRUE",
        product_id,
    )
    return int(value or 0)


async def list_reviews(
    conn: asyncpg.Connection, product_id: UUID, limit: int, offset: int
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT r.id, r.product_id, r.rating, r.comment, r.verified_purchase,
               r.created_at, u.email
        FROM public.product_reviews r
        LEFT JOIN public.users u ON u.id = r.user_id
        WHERE r.product_id = $1 AND r.is_approved = TRUE
        ORDER BY r.created_at DESC
        LIMIT $2 OFFSET $3
        """,
        product_id,
        limit,
        offset,
    )


async def find_purchase_order(
    conn: asyncpg.Connection, user_id: UUID, product_id: UUID, order_id: UUID | None
) -> UUID | None:
    """Newest completed order of this user containing the product."""
    return await conn.fetchval(
        """
        SELECT o.id
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        JOIN public.product_variants v ON v.id = oi.variant_id
        WHERE o.user_id = $1 AND v.product_id = $2
          AND o.status IN ('DELIVERED', 'COMPLETED')
          AND ($3::uuid IS NULL OR o.id = $3)
        ORDER BY o.created_at DESC
        LIMIT 1
        """,
        user_id,
        product_id,
        order_id,
    )


async def lock_review(conn: asyncpg.Connection, user_id: UUID, product_id: UUID) -> None:
    """Serialise submissions until commit: the table has no unique constraint."""
    await conn.execute(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        f"review:{user_id}:{product_id}",
    )


async def has_review(conn: asyncpg.Connection, user_id: UUID, product_id: UUID) -> bool:
    return bool(
        await conn.fetchval(
            "SELECT EXISTS (SELECT 1 FROM public.product_reviews "
            "WHERE user_id = $1 AND product_id = $2)",
            user_id,
            product_id,
        )
    )


async def insert_review(
    conn: asyncpg.Connection,
    *,
    product_id: UUID,
    user_id: UUID,
    order_id: UUID,
    rating: int,
    comment: str,
) -> UUID:
    row = await conn.fetchrow(
        """
        INSERT INTO public.product_reviews (
            product_id, user_id, order_id, rating, comment, verified_purchase, is_approved
        ) VALUES ($1, $2, $3, $4, $5, TRUE, TRUE)
        RETURNING id
        """,
        product_id,
        user_id,
        order_id,
        rating,
        comment,
    )
    return row["id"]


async def review_stats(conn: asyncpg.Connection, product_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT avg(rating)::float AS avg_rating, count(*)::int AS n "
        "FROM public.product_reviews WHERE product_id = $1 AND is_approved = TRUE",
        product_id,
    )


async def aspect_rows(conn: asyncpg.Connection, product_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT aspect_key, n_active, n_neg, n_neu, n_pos, eb_neg_rate, qc_alert_level
        FROM public.product_aspect_qc_summary
        WHERE product_id = $1
        ORDER BY eb_neg_rate DESC, aspect_key ASC
        """,
        product_id,
    )


async def insert_event(
    conn: asyncpg.Connection,
    *,
    user_id: UUID | None,
    session_id: str,
    event_type: str,
    source_surface: str,
    rec_request_id: UUID | None,
    variant_id: UUID | None,
    ip_hmac: str,
    utm_source: str | None,
    utm_medium: str | None,
    utm_campaign: str | None,
    utm_content: str | None,
    ref_code: str | None,
    device_type: str = "desktop",
) -> UUID:
    row = await conn.fetchrow(
        """
        INSERT INTO public.user_events (
            user_id, session_id, event_type, source_surface, rec_request_id,
            variant_id, ip_hmac, utm_source, utm_medium, utm_campaign,
            utm_content, ref_code, device_type
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id
        """,
        user_id,
        session_id,
        event_type,
        source_surface,
        rec_request_id,
        variant_id,
        ip_hmac,
        utm_source,
        utm_medium,
        utm_campaign,
        utm_content,
        ref_code,
        device_type,
    )
    return row["id"]


async def get_partner(conn: asyncpg.Connection, user_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, code, display_name, commission_rate_bps, status "
        "FROM public.affiliate_partners WHERE user_id = $1 "
        "ORDER BY created_at DESC LIMIT 1",
        user_id,
    )


async def commission_totals(conn: asyncpg.Connection, partner_id: UUID) -> list[asyncpg.Record]:
    """Already paid rows always count; others only while the order is paid and kept."""
    return await conn.fetch(
        """
        SELECT a.status, COALESCE(SUM(a.commission_vnd), 0)::bigint AS total,
               COUNT(*)::int AS orders
        FROM public.affiliate_attributions a
        JOIN public.orders o ON o.id = a.order_id
        WHERE a.partner_id = $1 AND a.status <> 'VOIDED'
          AND (a.status = 'PAID'
               OR (o.payment_status IN ('PAID', 'PARTIALLY_REFUNDED')
                   AND o.status NOT IN ('CANCELLED', 'RETURNED')))
        GROUP BY a.status
        """,
        partner_id,
    )


async def insert_newsletter_subscriber(
    conn: asyncpg.Connection,
    *,
    email: str,
    marketing_opt_in: bool,
    ip_hmac: str,
) -> UUID:
    reactivated = await conn.fetchrow(
        """
        UPDATE public.newsletter_subscribers
        SET marketing_opt_in = $2,
            ip_hmac = $3,
            subscribed_at = now(),
            unsubscribed_at = NULL
        WHERE lower(email) = lower($1)
          AND unsubscribed_at IS NOT NULL
        RETURNING id
        """,
        email,
        marketing_opt_in,
        ip_hmac,
    )
    if reactivated is not None:
        return reactivated["id"]

    row = await conn.fetchrow(
        """
        INSERT INTO public.newsletter_subscribers (
            email, marketing_opt_in, ip_hmac
        ) VALUES ($1, $2, $3)
        RETURNING id
        """,
        email,
        marketing_opt_in,
        ip_hmac,
    )
    return row["id"]


async def unsubscribe_newsletter_subscriber(
    conn: asyncpg.Connection,
    *,
    email: str,
) -> bool:
    row = await conn.fetchrow(
        """
        UPDATE public.newsletter_subscribers
        SET marketing_opt_in = FALSE,
            unsubscribed_at = now()
        WHERE lower(email) = lower($1)
          AND unsubscribed_at IS NULL
        RETURNING id
        """,
        email,
    )
    return row is not None