"""Database repository for pos module (asyncpg :6543, statement_cache_size=0)."""

from datetime import datetime
from uuid import UUID

import asyncpg


async def lock_key(conn: asyncpg.Connection, key: str) -> None:
    """Serialise concurrent retries of the same request until commit."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", key)


async def available_qty(conn: asyncpg.Connection, variant_id: UUID, warehouse_id: UUID) -> int:
    value = await conn.fetchval(
        "SELECT on_hand - reserved FROM public.inventory_balances "
        "WHERE variant_id = $1 AND warehouse_id = $2",
        variant_id,
        warehouse_id,
    )
    return max(0, int(value or 0))


async def get_order_by_code(conn: asyncpg.Connection, order_code: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT o.id, o.order_code, o.warehouse_id, o.status, o.payment_status,
               o.subtotal_vnd, o.discount_amount, o.total_vnd, o.paid_at,
               o.receipt_signature, o.shipping_recipient,
               v.code AS voucher_code, a.provider
        FROM public.orders o
        LEFT JOIN public.vouchers v ON v.id = o.voucher_id
        JOIN public.payment_attempts a
          ON a.order_id = o.id AND a.idempotency_key = o.id::text || ':offline'
        WHERE o.order_code = $1
        """,
        order_code,
    )


async def get_order_lines(conn: asyncpg.Connection, order_id: UUID) -> list[asyncpg.Record]:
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


async def insert_pos_order(
    conn: asyncpg.Connection,
    *,
    order_code: str,
    warehouse_id: UUID,
    cashier_id: UUID,
    subtotal_vnd: int,
    ip_hmac: str,
    customer_phone: str | None = None,
) -> UUID:
    return await conn.fetchval(
        """
        INSERT INTO public.orders
            (order_code, channel, fulfillment_method, warehouse_id, cashier_id, status,
             payment_status, subtotal_vnd, total_vnd, shipping_recipient, ip_hmac)
        VALUES ($1, 'POS', 'POS_TAKEAWAY', $2, $3, 'PENDING_PAYMENT', 'UNPAID', $4, $4, $5, $6)
        RETURNING id
        """,
        order_code,
        warehouse_id,
        cashier_id,
        subtotal_vnd,
        customer_phone,
        ip_hmac,
    )


async def redeem_voucher(
    conn: asyncpg.Connection, code: str, order_id: UUID, subtotal_vnd: int
) -> int:
    """Walk-in customer: user_id is NULL, so only the global usage limit applies."""
    value = await conn.fetchval(
        "SELECT public.redeem_voucher_atomic($1, NULL, $2, $3)", code, order_id, subtotal_vnd
    )
    return int(value)


async def deduct_stock(conn: asyncpg.Connection, items_json: str, ref_id: UUID) -> None:
    await conn.fetchval(
        "SELECT public.pos_deduct_stock_batch_atomic($1::jsonb, $2)", items_json, ref_id
    )


async def complete_order(conn: asyncpg.Connection, order_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.orders SET status = 'COMPLETED', completed_at = NOW(), "
        "updated_at = NOW() WHERE id = $1",
        order_id,
    )


async def mark_returned(conn: asyncpg.Connection, order_id: UUID) -> None:
    await conn.execute(
        "UPDATE public.orders SET status = 'RETURNED', updated_at = NOW() WHERE id = $1",
        order_id,
    )


# ------------------------------------------------------------- returns
async def get_exchange(conn: asyncpg.Connection, exchange_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, type, reason, refund_vnd FROM public.returns_exchanges WHERE id = $1",
        exchange_id,
    )


async def get_exchange_items(conn: asyncpg.Connection, exchange_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        "SELECT order_item_id, qty, condition, exchange_variant_id "
        "FROM public.return_exchange_items WHERE return_exchange_id = $1",
        exchange_id,
    )


async def has_exchange(conn: asyncpg.Connection, order_id: UUID) -> bool:
    return await conn.fetchval(
        """
        SELECT EXISTS (
            SELECT 1 FROM public.return_exchange_items i
            JOIN public.returns_exchanges r ON r.id = i.return_exchange_id
            WHERE r.order_id = $1 AND i.exchange_variant_id IS NOT NULL
              AND r.status NOT IN ('REJECTED', 'CANCELLED'))
        """,
        order_id,
    )


async def returned_quantities(conn: asyncpg.Connection, order_id: UUID) -> dict[UUID, int]:
    rows = await conn.fetch(
        """
        SELECT i.order_item_id, SUM(i.qty) AS qty
        FROM public.return_exchange_items i
        JOIN public.returns_exchanges r ON r.id = i.return_exchange_id
        WHERE r.order_id = $1 AND r.status NOT IN ('REJECTED', 'CANCELLED')
        GROUP BY i.order_item_id
        """,
        order_id,
    )
    return {r["order_item_id"]: int(r["qty"]) for r in rows}


async def insert_exchange(
    conn: asyncpg.Connection,
    *,
    exchange_id: UUID,
    order_id: UUID,
    processed_by: UUID,
    warehouse_id: UUID,
    is_defective: bool,
    refund_vnd: int,
    kind: str,
    reason: str,
) -> None:
    await conn.execute(
        """
        INSERT INTO public.returns_exchanges
            (id, order_id, processed_by, branch_warehouse_id, is_defective, refund_vnd,
             status, type, reason, resolved_at)
        VALUES ($1, $2, $3, $4, $5, $6, 'COMPLETED', $7, $8, NOW())
        """,
        exchange_id,
        order_id,
        processed_by,
        warehouse_id,
        is_defective,
        refund_vnd,
        kind,
        reason,
    )


async def insert_exchange_items(
    conn: asyncpg.Connection,
    rows: list[tuple[UUID, UUID, UUID, int, str, int, UUID | None]],
) -> None:
    """rows: (exchange_id, order_item_id, variant_id, qty, condition, refund, new_variant)."""
    await conn.executemany(
        """
        INSERT INTO public.return_exchange_items
            (return_exchange_id, order_item_id, variant_id, qty, condition, refund_vnd,
             exchange_variant_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        """,
        rows,
    )


async def adjust_stock(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID,
    variant_id: UUID,
    delta: int,
    reason_code: str,
    actor_id: UUID,
    note: str,
    key: str,
) -> None:
    await conn.fetchval(
        "SELECT public.adjust_inventory_atomic($1, $2, $3, $4, $5, $6, $7)",
        warehouse_id,
        variant_id,
        delta,
        reason_code,
        actor_id,
        note,
        key,
    )


# ------------------------------------------------------------- shift summary
async def shift_sales(
    conn: asyncpg.Connection,
    warehouse_id: UUID,
    cashier_id: UUID | None,
    start: datetime,
    end: datetime,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT a.provider, COUNT(*) AS orders, SUM(o.subtotal_vnd) AS gross,
               SUM(o.discount_amount) AS discount, SUM(o.total_vnd) AS total
        FROM public.orders o
        JOIN public.payment_attempts a
          ON a.order_id = o.id AND a.idempotency_key = o.id::text || ':offline'
        WHERE o.channel = 'POS' AND o.warehouse_id = $1
          AND ($2::uuid IS NULL OR o.cashier_id = $2)
          AND o.paid_at >= $3 AND o.paid_at < $4
        GROUP BY a.provider
        """,
        warehouse_id,
        cashier_id,
        start,
        end,
    )


async def shift_returns(
    conn: asyncpg.Connection,
    warehouse_id: UUID,
    staff_id: UUID | None,
    start: datetime,
    end: datetime,
) -> list[asyncpg.Record]:
    """One row per (type, surcharge provider)."""
    return await conn.fetch(
        """
        SELECT r.type, a.provider, COUNT(*) AS n, SUM(r.refund_vnd) AS refund,
               COALESCE(SUM(a.amount_vnd), 0) AS surcharge
        FROM public.returns_exchanges r
        LEFT JOIN public.payment_attempts a
          ON a.order_id = r.order_id
         AND a.idempotency_key = r.order_id::text || ':exchange:' || r.id::text
        WHERE r.branch_warehouse_id = $1 AND r.status = 'COMPLETED'
          AND ($2::uuid IS NULL OR r.processed_by = $2)
          AND r.created_at >= $3 AND r.created_at < $4
        GROUP BY r.type, a.provider
        """,
        warehouse_id,
        staff_id,
        start,
        end,
    )


async def get_warehouse_info(
    conn: asyncpg.Connection, warehouse_id: UUID
) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, code FROM public.warehouses WHERE id = $1",
        warehouse_id,
    )


async def get_default_retail_warehouse(conn: asyncpg.Connection) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT id, code
        FROM public.warehouses
        WHERE is_hub = FALSE AND is_virtual = FALSE
        ORDER BY CASE WHEN code = 'HCM-Q1' THEN 0 ELSE 1 END, code
        LIMIT 1
        """
    )


async def search_branch_products(
    conn: asyncpg.Connection,
    warehouse_id: UUID,
    *,
    q: str | None = None,
    limit: int = 12,
) -> list[asyncpg.Record]:
    pattern = f"%{q.strip()}%" if q and q.strip() else None
    return await conn.fetch(
        """
        SELECT pv.id,
               pv.sku,
               pv.ean13,
               pv.color,
               pv.size,
               pv.list_price,
               pv.sale_price,
               p.id AS product_id,
               p.slug AS product_slug,
               p.name AS product_name,
               (
                   SELECT pi.image_key
                   FROM public.product_images pi
                   WHERE pi.product_id = p.id
                   ORDER BY pi.is_primary DESC, pi.sort_order
                   LIMIT 1
               ) AS image_key,
               (ib.on_hand - ib.reserved)::integer AS available_qty
        FROM public.inventory_balances ib
        JOIN public.product_variants pv ON pv.id = ib.variant_id
        JOIN public.products p ON p.id = pv.product_id
        WHERE ib.warehouse_id = $1
          AND pv.is_active = TRUE
          AND p.is_active = TRUE
          AND (ib.on_hand - ib.reserved) > 0
          AND (
              $2::text IS NULL
              OR p.name ILIKE $2
              OR pv.sku ILIKE $2
              OR COALESCE(pv.ean13, '') ILIKE $2
              OR COALESCE(pv.color, '') ILIKE $2
              OR COALESCE(pv.size, '') ILIKE $2
          )
        ORDER BY (ib.on_hand - ib.reserved) DESC, p.name ASC, pv.sku ASC
        LIMIT $3
        """,
        warehouse_id,
        pattern,
        limit,
    )
