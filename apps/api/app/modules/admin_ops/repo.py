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


async def list_vouchers(conn: asyncpg.Connection, *, limit: int = 100) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT id, code, discount_type, discount_value, min_order_vnd,
               max_discount_vnd, usage_limit, used_count, per_user_limit,
               start_at, end_at, is_active
        FROM public.vouchers
        ORDER BY start_at DESC, code ASC
        LIMIT $1
        """,
        limit,
    )


async def set_voucher_active(
    conn: asyncpg.Connection, voucher_id: UUID, is_active: bool
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        UPDATE public.vouchers
        SET is_active = $2
        WHERE id = $1
        RETURNING id, code, is_active
        """,
        voucher_id,
        is_active,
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


async def list_affiliates(conn: asyncpg.Connection, *, limit: int = 100) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT p.id, p.code, p.display_name, p.commission_rate_bps, p.status, p.created_at,
               COUNT(a.id)::int AS orders_count,
               COALESCE(SUM(a.order_net_vnd), 0)::bigint AS total_net_vnd,
               COALESCE(SUM(a.commission_vnd), 0)::bigint AS total_commission_vnd
        FROM public.affiliate_partners p
        LEFT JOIN public.affiliate_attributions a ON a.partner_id = p.id
        GROUP BY p.id, p.code, p.display_name, p.commission_rate_bps, p.status, p.created_at
        ORDER BY p.created_at DESC, p.code ASC
        LIMIT $1
        """,
        limit,
    )


async def set_affiliate_status(
    conn: asyncpg.Connection, affiliate_id: UUID, status: str
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        UPDATE public.affiliate_partners
        SET status = $2
        WHERE id = $1
        RETURNING id, code, status
        """,
        affiliate_id,
        status,
    )


# --- Admin Orders ---
_ORDER_FILTER = """
    WHERE ($1::text IS NULL OR o.status = $1::text)
      AND ($2::text IS NULL OR o.payment_status = $2::text)
      AND ($3::text IS NULL OR o.channel = $3::text)
      AND ($4::uuid IS NULL OR o.warehouse_id = $4::uuid)
      AND (
          $5::text IS NULL
          OR o.order_code ILIKE $5::text
          OR COALESCE(o.shipping_recipient, '') ILIKE $5::text
      )
"""


async def count_admin_orders(
    conn: asyncpg.Connection,
    status: str | None,
    payment_status: str | None,
    channel: str | None,
    warehouse_id: UUID | None,
    search_like: str | None,
) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.orders o" + _ORDER_FILTER,
        status,
        payment_status,
        channel,
        warehouse_id,
        search_like,
    )
    return int(value or 0)


async def list_admin_orders(
    conn: asyncpg.Connection,
    status: str | None,
    payment_status: str | None,
    channel: str | None,
    warehouse_id: UUID | None,
    search_like: str | None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT o.id, o.order_code, o.channel, o.fulfillment_method,
               o.warehouse_id, w.code AS warehouse_code, o.status, o.payment_status,
               o.subtotal_vnd, o.discount_amount, o.shipping_fee_vnd, o.total_vnd,
               o.shipping_recipient, o.shipping_address, o.receipt_signature, o.created_at,
               trk.carrier_name, trk.tracking_code, trk.tracking_url,
               trk.estimated_delivery_date
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        LEFT JOIN LATERAL (
            SELECT NULLIF(ae.payload->>'carrier_name', '') AS carrier_name,
                   NULLIF(ae.payload->>'tracking_code', '') AS tracking_code,
                   NULLIF(ae.payload->>'tracking_url', '') AS tracking_url,
                   NULLIF(ae.payload->>'estimated_delivery_date', '') AS estimated_delivery_date
            FROM public.audit_events ae
            WHERE ae.entity_type = 'order'
              AND ae.entity_id = o.id
              AND ae.action = 'ORDER_STATUS_UPDATED'
              AND (
                  NULLIF(ae.payload->>'tracking_code', '') IS NOT NULL
                  OR NULLIF(ae.payload->>'carrier_name', '') IS NOT NULL
              )
            ORDER BY ae.created_at DESC, ae.id DESC
            LIMIT 1
        ) trk ON TRUE
        """
        + _ORDER_FILTER
        + "ORDER BY o.created_at DESC, o.id DESC LIMIT $6 OFFSET $7",
        status,
        payment_status,
        channel,
        warehouse_id,
        search_like,
        limit,
        offset,
    )


async def lock_admin_order(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, order_code, warehouse_id, status, payment_status, total_vnd, paid_at
        FROM public.orders
        WHERE id = $1
        FOR UPDATE
        """,
        order_id,
    )


async def update_admin_order_status(
    conn: asyncpg.Connection,
    order_id: UUID,
    *,
    status: str,
    payment_status: str,
    set_paid_at: bool,
) -> asyncpg.Record:
    paid_expr = "COALESCE(paid_at, NOW())" if set_paid_at else "paid_at"
    row = await conn.fetchrow(
        f"""
        UPDATE public.orders
        SET status = $2,
            payment_status = $3,
            paid_at = {paid_expr},
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, order_code, status, payment_status
        """,
        order_id,
        status,
        payment_status,
    )
    assert row is not None
    return row


# --- Admin Returns ---
_RETURN_FILTER = """
    WHERE ($1::text IS NULL OR r.status = $1::text)
      AND ($2::uuid IS NULL OR r.branch_warehouse_id = $2::uuid)
"""


async def count_admin_returns(
    conn: asyncpg.Connection, status: str | None, warehouse_id: UUID | None
) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.returns_exchanges r" + _RETURN_FILTER,
        status,
        warehouse_id,
    )
    return int(value or 0)


async def list_admin_returns(
    conn: asyncpg.Connection,
    status: str | None,
    warehouse_id: UUID | None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT r.id, r.order_id, o.order_code, o.total_vnd AS order_total_vnd,
               r.branch_warehouse_id, w.code AS warehouse_code, r.type, r.status,
               r.is_defective, r.refund_vnd, r.reason, r.created_at
        FROM public.returns_exchanges r
        JOIN public.orders o ON o.id = r.order_id
        JOIN public.warehouses w ON w.id = r.branch_warehouse_id
        """
        + _RETURN_FILTER
        + "ORDER BY r.created_at DESC, r.id DESC LIMIT $3 OFFSET $4",
        status,
        warehouse_id,
        limit,
        offset,
    )


async def lock_admin_return(conn: asyncpg.Connection, return_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT r.id, r.order_id, r.branch_warehouse_id, r.status, r.refund_vnd,
               o.status AS order_status, o.payment_status, o.total_vnd AS order_total_vnd
        FROM public.returns_exchanges r
        JOIN public.orders o ON o.id = r.order_id
        WHERE r.id = $1
        FOR UPDATE OF r, o
        """,
        return_id,
    )


async def update_return_and_order(
    conn: asyncpg.Connection,
    *,
    return_id: UUID,
    order_id: UUID,
    reviewer_id: UUID,
    new_return_status: str,
    new_order_status: str,
    new_payment_status: str,
) -> None:
    await conn.execute(
        """
        UPDATE public.returns_exchanges
        SET status = $2, processed_by = $3, updated_at = NOW()
        WHERE id = $1
        """,
        return_id,
        new_return_status,
        reviewer_id,
    )
    await conn.execute(
        """
        UPDATE public.orders
        SET status = $2, payment_status = $3, updated_at = NOW()
        WHERE id = $1
        """,
        order_id,
        new_order_status,
        new_payment_status,
    )


# --- Admin Products & Variants CRUD ---
_PRODUCT_FILTER = """
    WHERE (
        $1::text IS NULL
        OR p.name ILIKE $1
        OR p.spu_code ILIKE $1
        OR p.slug ILIKE $1
        OR EXISTS (
            SELECT 1 FROM public.product_variants pv_s
            WHERE pv_s.product_id = p.id
              AND (pv_s.sku ILIKE $1 OR pv_s.ean13 ILIKE $1)
        )
    )
      AND ($2::boolean IS NULL OR p.is_active = $2::boolean)
      AND ($3::uuid IS NULL OR p.category_id = $3::uuid)
"""


async def fetch_admin_products_summary(conn: asyncpg.Connection) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT
            COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_total,
            COUNT(*) FILTER (WHERE is_active = FALSE)::int AS hidden_total,
            (SELECT COUNT(*)::int FROM public.product_variants) AS total_variants
        FROM public.products
        """
    )


async def count_admin_products(
    conn: asyncpg.Connection,
    search_like: str | None,
    *,
    is_active: bool | None = None,
    category_id: UUID | None = None,
) -> int:
    value = await conn.fetchval(
        "SELECT count(*) FROM public.products p" + _PRODUCT_FILTER,
        search_like,
        is_active,
        category_id,
    )
    return int(value or 0)


async def list_admin_products(
    conn: asyncpg.Connection,
    search_like: str | None,
    limit: int,
    offset: int,
    *,
    is_active: bool | None = None,
    category_id: UUID | None = None,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT p.id, p.spu_code, p.slug, p.name, p.description, p.category_id,
               c.name AS category_name, p.is_active, p.created_at,
               (SELECT pi.image_key FROM public.product_images pi
                 WHERE pi.product_id = p.id
                 ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS image_key,
               (SELECT count(*)::int FROM public.product_variants pv
                 WHERE pv.product_id = p.id) AS variant_count,
               COALESCE((SELECT MIN(pv.sale_price) FROM public.product_variants pv
                 WHERE pv.product_id = p.id AND pv.is_active), 0)::bigint AS min_sale_price_vnd,
               COALESCE((SELECT MAX(pv.sale_price) FROM public.product_variants pv
                 WHERE pv.product_id = p.id AND pv.is_active), 0)::bigint AS max_sale_price_vnd,
               COALESCE((
                 SELECT SUM(b.available)::int
                 FROM public.inventory_balances b
                 JOIN public.warehouses w ON w.id = b.warehouse_id AND w.is_virtual = FALSE
                 JOIN public.product_variants pv ON pv.id = b.variant_id
                 WHERE pv.product_id = p.id
               ), 0) AS total_available_stock
        FROM public.products p
        LEFT JOIN public.categories c ON c.id = p.category_id
        """
        + _PRODUCT_FILTER
        + "ORDER BY p.created_at DESC, p.id DESC LIMIT $4 OFFSET $5",
        search_like,
        is_active,
        category_id,
        limit,
        offset,
    )


async def list_variants_for_products(
    conn: asyncpg.Connection, product_ids: list[UUID]
) -> list[asyncpg.Record]:
    if not product_ids:
        return []
    return await conn.fetch(
        """
        SELECT pv.id, pv.product_id, pv.sku, pv.ean13, pv.color, pv.size,
               pv.list_price, pv.sale_price, pv.unit_cost, pv.is_active,
               COALESCE((
                 SELECT SUM(b.available)::int
                 FROM public.inventory_balances b
                 JOIN public.warehouses w ON w.id = b.warehouse_id AND w.is_virtual = FALSE
                 WHERE b.variant_id = pv.id
               ), 0) AS available_stock
        FROM public.product_variants pv
        WHERE pv.product_id = ANY($1::uuid[])
        ORDER BY pv.created_at ASC, pv.sku ASC
        """,
        product_ids,
    )


async def insert_product(
    conn: asyncpg.Connection,
    *,
    category_id: UUID,
    spu_code: str,
    slug: str,
    name: str,
    description: str,
    is_active: bool,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        INSERT INTO public.products (category_id, spu_code, slug, name, description, is_active)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, spu_code, slug, name
        """,
        category_id,
        spu_code,
        slug,
        name,
        description,
        is_active,
    )
    assert row is not None
    return row


async def upsert_primary_image(conn: asyncpg.Connection, product_id: UUID, image_key: str) -> None:
    await conn.execute(
        "UPDATE public.product_images SET is_primary = FALSE WHERE product_id = $1",
        product_id,
    )
    await conn.execute(
        """
        INSERT INTO public.product_images (product_id, image_key, sort_order, is_primary)
        VALUES ($1, $2, 0, TRUE)
        """,
        product_id,
        image_key,
    )


async def update_product(
    conn: asyncpg.Connection,
    product_id: UUID,
    *,
    category_id: UUID | None,
    name: str | None,
    description: str | None,
    is_active: bool | None,
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        UPDATE public.products
        SET category_id = COALESCE($2, category_id),
            name = COALESCE($3, name),
            description = COALESCE($4, description),
            is_active = COALESCE($5, is_active)
        WHERE id = $1
        RETURNING id, spu_code, name, is_active
        """,
        product_id,
        category_id,
        name,
        description,
        is_active,
    )


async def insert_variant(
    conn: asyncpg.Connection,
    *,
    product_id: UUID,
    sku: str,
    ean13: str,
    color: str,
    size: str,
    list_price_vnd: int,
    sale_price_vnd: int,
    unit_cost_vnd: int,
    is_active: bool,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        INSERT INTO public.product_variants (
            product_id, sku, ean13, color, size, list_price, sale_price, unit_cost, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id, sku, product_id
        """,
        product_id,
        sku,
        ean13,
        color,
        size,
        list_price_vnd,
        sale_price_vnd,
        unit_cost_vnd,
        is_active,
    )
    assert row is not None
    return row


async def get_variant_by_id(conn: asyncpg.Connection, variant_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, product_id, sku, list_price, sale_price, unit_cost, is_active
        FROM public.product_variants
        WHERE id = $1
        FOR UPDATE
        """,
        variant_id,
    )


async def update_variant(
    conn: asyncpg.Connection,
    variant_id: UUID,
    *,
    list_price_vnd: int,
    sale_price_vnd: int,
    unit_cost_vnd: int,
    is_active: bool,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        UPDATE public.product_variants
        SET list_price = $2,
            sale_price = $3,
            unit_cost = $4,
            is_active = $5
        WHERE id = $1
        RETURNING id, sku, list_price, sale_price, unit_cost, is_active
        """,
        variant_id,
        list_price_vnd,
        sale_price_vnd,
        unit_cost_vnd,
        is_active,
    )
    assert row is not None
    return row


# --- Admin Home Dashboard Summary ---
async def fetch_dashboard_kpis(
    conn: asyncpg.Connection,
    *,
    days: int,
    warehouse_id: UUID | None,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        SELECT
            COALESCE(SUM(total_vnd) FILTER (
                WHERE status <> 'CANCELLED'
                  AND created_at >= NOW() - make_interval(days => $1)
            ), 0)::bigint AS net_revenue_vnd,
            COALESCE(SUM(total_vnd) FILTER (
                WHERE status <> 'CANCELLED'
                  AND created_at >= NOW() - make_interval(days => $1 * 2)
                  AND created_at < NOW() - make_interval(days => $1)
            ), 0)::bigint AS prev_net_revenue_vnd,
            COUNT(*) FILTER (
                WHERE status <> 'CANCELLED'
                  AND created_at >= NOW() - make_interval(days => $1)
            )::int AS orders_count,
            COUNT(*) FILTER (
                WHERE status <> 'CANCELLED'
                  AND created_at >= NOW() - make_interval(days => $1 * 2)
                  AND created_at < NOW() - make_interval(days => $1)
            )::int AS prev_orders_count,
            (
                SELECT COUNT(*)::int
                FROM public.returns_exchanges r
                WHERE r.created_at >= NOW() - make_interval(days => $1)
                  AND ($2::uuid IS NULL OR r.branch_warehouse_id = $2::uuid)
            ) AS returns_count,
            (
                SELECT COUNT(*)::int
                FROM public.vouchers v
                WHERE v.is_active = TRUE
                  AND v.start_at <= NOW()
                  AND v.end_at >= NOW()
            ) AS active_vouchers_count
        FROM public.orders o
        WHERE ($2::uuid IS NULL OR o.warehouse_id = $2::uuid)
          AND o.created_at >= NOW() - make_interval(days => $1 * 2)
        """,
        days,
        warehouse_id,
    )
    assert row is not None
    return row


async def fetch_dashboard_todo(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID | None,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        SELECT
            (
                SELECT COUNT(*)::int
                FROM public.orders o
                WHERE o.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'PACKING')
                  AND ($1::uuid IS NULL OR o.warehouse_id = $1::uuid)
            ) AS pending_orders,
            (
                SELECT COUNT(*)::int
                FROM public.returns_exchanges r
                WHERE r.status = 'REQUESTED'
                  AND ($1::uuid IS NULL OR r.branch_warehouse_id = $1::uuid)
            ) AS pending_returns,
            (
                SELECT COUNT(*)::int
                FROM public.inventory_balances b
                JOIN public.warehouses w ON w.id = b.warehouse_id
                WHERE b.available < 5
                  AND (
                      ($1::uuid IS NULL AND w.is_virtual = FALSE)
                      OR b.warehouse_id = $1::uuid
                  )
            ) AS low_stock_skus,
            (
                SELECT COUNT(*)::int
                FROM public.stock_transfers t
                WHERE t.status = 'DRAFT'
                  AND (
                      $1::uuid IS NULL
                      OR t.from_warehouse_id = $1::uuid
                      OR t.to_warehouse_id = $1::uuid
                  )
            ) AS draft_transfers,
            (
                SELECT COUNT(*)::int
                FROM public.anomaly_alerts a
                WHERE a.status = 'OPEN'
                  AND ($1::uuid IS NULL OR a.warehouse_id = $1::uuid)
            ) AS open_fraud_alerts,
            (
                SELECT COUNT(*)::int
                FROM public.product_aspect_qc_summary q
                WHERE q.qc_alert_level <> 'OK'
            ) AS high_qc_alerts
        """,
        warehouse_id,
    )
    assert row is not None
    return row


async def fetch_dashboard_channels(
    conn: asyncpg.Connection,
    *,
    days: int,
    warehouse_id: UUID | None,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT
            o.channel,
            COUNT(*)::int AS orders_count,
            COALESCE(SUM(o.total_vnd), 0)::bigint AS net_revenue_vnd
        FROM public.orders o
        WHERE o.status <> 'CANCELLED'
          AND o.created_at >= NOW() - make_interval(days => $1)
          AND ($2::uuid IS NULL OR o.warehouse_id = $2::uuid)
        GROUP BY o.channel
        ORDER BY net_revenue_vnd DESC, o.channel ASC
        """,
        days,
        warehouse_id,
    )


async def fetch_dashboard_recent_orders(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID | None,
    limit: int = 6,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT o.id, o.order_code,
               COALESCE(NULLIF(BTRIM(o.shipping_recipient), ''), 'Khách tại quầy') AS customer_name,
               o.channel, w.code AS warehouse_code, o.total_vnd,
               o.status, o.payment_status, o.created_at
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        WHERE ($1::uuid IS NULL OR o.warehouse_id = $1::uuid)
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $2
        """,
        warehouse_id,
        limit,
    )


async def fetch_dashboard_low_stock(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID | None,
    limit: int = 5,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT v.sku,
               COALESCE(p.name, v.sku) AS product_name,
               v.color, v.size,
               w.code AS warehouse_code,
               w.name AS warehouse_name,
               b.available AS available_qty
        FROM public.inventory_balances b
        JOIN public.warehouses w ON w.id = b.warehouse_id
        JOIN public.product_variants v ON v.id = b.variant_id
        LEFT JOIN public.products p ON p.id = v.product_id
        WHERE b.available < 5
          AND (
              ($1::uuid IS NULL AND w.is_virtual = FALSE)
              OR b.warehouse_id = $1::uuid
          )
        ORDER BY b.available ASC, w.is_hub DESC, v.sku ASC
        LIMIT $2
        """,
        warehouse_id,
        limit,
    )
