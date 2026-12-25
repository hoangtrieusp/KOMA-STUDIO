"""Database repository for the orders module (asyncpg :6543, statement_cache_size=0).

SQL only; business rules live in service.py. Inventory is mutated exclusively through
the atomic RPCs (see SPEC_SV2 rule 2) -- never write to inventory_balances directly.
"""

from uuid import UUID

import asyncpg

_PRIMARY_IMAGE_SQL = """
    (SELECT i.image_key FROM public.product_images i
      WHERE i.product_id = p.id
      ORDER BY i.is_primary DESC, i.sort_order
      LIMIT 1)
"""


# ---------------------------------------------------------------- cart
async def lock_user_cart(conn: asyncpg.Connection, user_id: UUID) -> None:
    """Serialise cart writes per user (carts.user_id has no UNIQUE constraint)."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", f"cart:{user_id}")


async def get_cart_row(conn: asyncpg.Connection, user_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, items_json
        FROM public.carts
        WHERE user_id = $1
        ORDER BY updated_at DESC
        LIMIT 1
        """,
        user_id,
    )


async def save_cart(
    conn: asyncpg.Connection, user_id: UUID, cart_id: UUID | None, items_json: str
) -> None:
    if cart_id is None:
        await conn.execute(
            "INSERT INTO public.carts (user_id, items_json) VALUES ($1, $2::jsonb)",
            user_id,
            items_json,
        )
    else:
        await conn.execute(
            "UPDATE public.carts SET items_json = $2::jsonb, updated_at = NOW() WHERE id = $1",
            cart_id,
            items_json,
        )


async def get_priced_variants(
    conn: asyncpg.Connection, variant_ids: list[UUID]
) -> list[asyncpg.Record]:
    # unit_cost is needed to snapshot order_items but must never leave the backend.
    return await conn.fetch(
        f"""
        SELECT v.id, v.sku, v.color, v.size, v.sale_price, v.unit_cost,
               p.name AS product_name,
               {_PRIMARY_IMAGE_SQL} AS image_key
        FROM public.product_variants v
        JOIN public.products p ON p.id = v.product_id
        WHERE v.id = ANY($1::uuid[]) AND v.is_active AND p.is_active
        """,
        variant_ids,
    )


# ------------------------------------------------------------- vouchers
async def get_voucher_by_code(conn: asyncpg.Connection, code: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, code, discount_type, discount_value, min_order_vnd, start_at, end_at,
               is_active, usage_limit, used_count, max_discount_vnd
        FROM public.vouchers
        WHERE code = $1
        """,
        code,
    )


async def list_public_vouchers(conn: asyncpg.Connection, limit: int = 12) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT code, discount_type, discount_value, min_order_vnd, max_discount_vnd,
               start_at, end_at, usage_limit, used_count
        FROM public.vouchers
        WHERE is_active = TRUE
          AND start_at <= NOW()
          AND end_at > NOW()
          AND (usage_limit IS NULL OR used_count < usage_limit)
        ORDER BY end_at ASC, discount_value DESC
        LIMIT $1
        """,
        limit,
    )


async def redeem_voucher(
    conn: asyncpg.Connection, code: str, user_id: UUID, order_id: UUID, subtotal_vnd: int
) -> int:
    value = await conn.fetchval(
        "SELECT public.redeem_voucher_atomic($1, $2, $3, $4)",
        code,
        user_id,
        order_id,
        subtotal_vnd,
    )
    return int(value)


# ----------------------------------------------------------- warehouses
async def get_warehouse_by_code(conn: asyncpg.Connection, code: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, code, is_virtual FROM public.warehouses WHERE code = $1", code
    )


async def get_warehouse_by_id(
    conn: asyncpg.Connection, warehouse_id: UUID
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, code, is_virtual FROM public.warehouses WHERE id = $1", warehouse_id
    )


# --------------------------------------------------------------- orders
async def insert_order(
    conn: asyncpg.Connection,
    *,
    order_code: str,
    user_id: UUID,
    channel: str,
    fulfillment_method: str,
    warehouse_id: UUID,
    status: str,
    payment_status: str,
    subtotal_vnd: int,
    shipping_fee_vnd: int,
    total_vnd: int,
    shipping_recipient: str,
    shipping_address: str | None,
    ip_hmac: str,
    utm_source: str | None,
    utm_medium: str | None,
    utm_campaign: str | None,
    ref_code: str | None,
) -> UUID:
    row = await conn.fetchrow(
        """
        INSERT INTO public.orders (
            order_code, user_id, channel, fulfillment_method, warehouse_id, status,
            payment_status, subtotal_vnd, discount_amount, shipping_fee_vnd, total_vnd,
            shipping_recipient, shipping_address, ip_hmac,
            utm_source, utm_medium, utm_campaign, ref_code
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        RETURNING id
        """,
        order_code,
        user_id,
        channel,
        fulfillment_method,
        warehouse_id,
        status,
        payment_status,
        subtotal_vnd,
        shipping_fee_vnd,
        total_vnd,
        shipping_recipient,
        shipping_address,
        ip_hmac,
        utm_source,
        utm_medium,
        utm_campaign,
        ref_code,
    )
    assert row is not None
    return row["id"]


async def insert_order_items(
    conn: asyncpg.Connection,
    order_id: UUID,
    rows: list[tuple[UUID, int, int, int, int]],
) -> None:
    """rows: (variant_id, qty, unit_price, unit_cost, voucher_discount_allocated)."""
    await conn.executemany(
        """
        INSERT INTO public.order_items
            (order_id, variant_id, qty, unit_price, unit_cost, voucher_discount_allocated)
        VALUES ($1, $2, $3, $4, $5, $6)
        """,
        [(order_id, *r) for r in rows],
    )


async def apply_discount(
    conn: asyncpg.Connection,
    order_id: UUID,
    *,
    voucher_id: UUID,
    discount_vnd: int,
    total_vnd: int,
) -> None:
    await conn.execute(
        """
        UPDATE public.orders
           SET voucher_id = $2, discount_amount = $3, total_vnd = $4, updated_at = NOW()
         WHERE id = $1
        """,
        order_id,
        voucher_id,
        discount_vnd,
        total_vnd,
    )


async def reserve_stock(
    conn: asyncpg.Connection, items_json: str, order_id: UUID, ttl_minutes: int
) -> None:
    await conn.fetchval(
        "SELECT public.reserve_stock_batch_atomic($1::jsonb, $2, $3)",
        items_json,
        order_id,
        ttl_minutes,
    )


async def get_reservation_expiry(conn: asyncpg.Connection, order_id: UUID):  # noqa: ANN201
    return await conn.fetchval(
        "SELECT MIN(expires_at) FROM public.stock_reservations "
        "WHERE order_id = $1 AND status = 'ACTIVE'",
        order_id,
    )


async def list_active_reservation_ids(conn: asyncpg.Connection, order_id: UUID) -> list[UUID]:
    # Same deterministic order as commit_order_reservations_atomic (deadlock-free).
    rows = await conn.fetch(
        """
        SELECT id FROM public.stock_reservations
         WHERE order_id = $1 AND status = 'ACTIVE'
         ORDER BY variant_id, warehouse_id, id
        """,
        order_id,
    )
    return [r["id"] for r in rows]


async def release_reservation(conn: asyncpg.Connection, reservation_id: UUID, reason: str) -> None:
    await conn.fetchval("SELECT public.release_reservation_atomic($1, $2)", reservation_id, reason)


_TRACKING_LATERAL_SQL = """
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


async def list_orders(
    conn: asyncpg.Connection, user_id: UUID, *, limit: int, offset: int
) -> list[asyncpg.Record]:
    return await conn.fetch(
        f"""
        SELECT o.id, o.order_code, o.channel, o.status, o.payment_status, o.total_vnd,
               o.created_at,
               trk.carrier_name, trk.tracking_code, trk.tracking_url,
               trk.estimated_delivery_date,
               COUNT(*) OVER () AS total
        FROM public.orders o
        {_TRACKING_LATERAL_SQL}
        WHERE o.user_id = $1
        ORDER BY o.created_at DESC, o.id
        LIMIT $2 OFFSET $3
        """,
        user_id,
        limit,
        offset,
    )


async def get_order_by_code(conn: asyncpg.Connection, order_code: str) -> asyncpg.Record | None:
    """Public non-PII lookup by order_code for cryptographic receipt verification."""
    return await conn.fetchrow(
        """
        SELECT o.id, o.order_code, o.channel, o.status, o.payment_status,
               o.total_vnd, o.paid_at, o.receipt_signature,
               w.code AS warehouse_code
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        WHERE UPPER(o.order_code) = UPPER($1)
        """,
        order_code.strip(),
    )


async def get_order(
    conn: asyncpg.Connection, order_id: UUID, user_id: UUID, *, for_update: bool = False
) -> asyncpg.Record | None:
    # No ip_hmac / platform_fee / unit_cost in the projection on purpose.
    lock = " FOR UPDATE OF o" if for_update else ""
    return await conn.fetchrow(
        f"""
        SELECT o.id, o.order_code, o.channel, o.fulfillment_method, o.status, o.payment_status,
               o.subtotal_vnd, o.discount_amount, o.shipping_fee_vnd, o.total_vnd,
               o.created_at, o.paid_at, o.receipt_signature,
               w.code AS warehouse_code, v.code AS voucher_code,
               trk.carrier_name, trk.tracking_code, trk.tracking_url,
               trk.estimated_delivery_date
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        LEFT JOIN public.vouchers v ON v.id = o.voucher_id
        {_TRACKING_LATERAL_SQL}
        WHERE o.id = $1 AND o.user_id = $2{lock}
        """,
        order_id,
        user_id,
    )


async def get_order_items(conn: asyncpg.Connection, order_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT oi.id, oi.variant_id, v.sku, p.name AS product_name, oi.qty, oi.unit_price,
               oi.voucher_discount_allocated
        FROM public.order_items oi
        JOIN public.product_variants v ON v.id = oi.variant_id
        JOIN public.products p ON p.id = v.product_id
        WHERE oi.order_id = $1
        ORDER BY oi.id
        """,
        order_id,
    )


async def get_order_warehouse_id(conn: asyncpg.Connection, order_id: UUID) -> UUID | None:
    return await conn.fetchval(
        "SELECT warehouse_id FROM public.orders WHERE id = $1",
        order_id,
    )


async def insert_return_request(
    conn: asyncpg.Connection,
    *,
    order_id: UUID,
    warehouse_id: UUID,
    is_defective: bool,
    refund_vnd: int,
    reason: str,
) -> asyncpg.Record:
    row = await conn.fetchrow(
        """
        INSERT INTO public.returns_exchanges (
            order_id, branch_warehouse_id, type, is_defective, refund_vnd, reason, status
        ) VALUES ($1, $2, 'RETURN', $3, $4, $5, 'REQUESTED')
        RETURNING id, order_id, type, status, is_defective, refund_vnd, reason, created_at
        """,
        order_id,
        warehouse_id,
        is_defective,
        refund_vnd,
        reason,
    )
    assert row is not None
    return row


async def mark_return_requested(conn: asyncpg.Connection, order_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.orders SET status = 'RETURN_REQUESTED', updated_at = NOW() WHERE id = $1",
        order_id,
    )


async def mark_cancelled(
    conn: asyncpg.Connection, order_id: UUID, *, status: str, reason: str
) -> None:
    await conn.execute(
        """
        UPDATE public.orders
           SET status = $2, cancel_reason = $3, cancelled_at = NOW(), updated_at = NOW()
         WHERE id = $1
        """,
        order_id,
        status,
        reason,
    )


async def store_receipt_signature(conn: asyncpg.Connection, order_id: UUID, signature: str) -> None:
    await conn.execute(
        "UPDATE public.orders SET receipt_signature = $2, updated_at = NOW() WHERE id = $1",
        order_id,
        signature,
    )


async def get_order_for_signing(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT o.id, o.order_code, o.total_vnd, o.channel, o.paid_at, w.code AS warehouse_code
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        WHERE o.id = $1
        """,
        order_id,
    )


# ------------------------------------------------------------ affiliate
async def get_affiliate_partner(conn: asyncpg.Connection, code: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, user_id, commission_rate_bps
        FROM public.affiliate_partners
        WHERE code = $1 AND status = 'ACTIVE'
        """,
        code,
    )


async def insert_attribution(
    conn: asyncpg.Connection,
    *,
    partner_id: UUID,
    order_id: UUID,
    ref_code: str,
    order_net_vnd: int,
    commission_vnd: int,
) -> None:
    await conn.execute(
        """
        INSERT INTO public.affiliate_attributions
            (partner_id, order_id, ref_code, order_net_vnd, commission_vnd)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (order_id) DO NOTHING
        """,
        partner_id,
        order_id,
        ref_code,
        order_net_vnd,
        commission_vnd,
    )


# ------------------------------------------------------------ receipts
async def get_receipt_order(conn: asyncpg.Connection, order_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT o.id, o.order_code, o.user_id, o.warehouse_id, o.channel, o.subtotal_vnd,
               o.discount_amount, o.shipping_fee_vnd, o.total_vnd, o.paid_at,
               o.receipt_signature, w.code AS warehouse_code, w.name AS warehouse_name
        FROM public.orders o
        JOIN public.warehouses w ON w.id = o.warehouse_id
        WHERE o.id = $1
        """,
        order_id,
    )


async def get_receipt_items(conn: asyncpg.Connection, order_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT v.sku, p.name AS product_name, oi.qty, oi.unit_price,
               oi.voucher_discount_allocated
        FROM public.order_items oi
        JOIN public.product_variants v ON v.id = oi.variant_id
        JOIN public.products p ON p.id = v.product_id
        WHERE oi.order_id = $1
        ORDER BY oi.id
        """,
        order_id,
    )
