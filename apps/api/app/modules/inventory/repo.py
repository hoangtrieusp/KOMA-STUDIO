"""Database repository for the inventory module.

Stock movements happen ONLY inside the atomic RPCs of migration 013
(dispatch / receive / adjust) -- never write to inventory_balances directly (SPEC rule 2).
Creating a DRAFT transfer touches no stock, so it is a plain INSERT.
"""

import json
from typing import Any
from uuid import UUID

import asyncpg


def _as_dict(value: Any) -> dict[str, Any]:
    """asyncpg returns jsonb as str unless a codec is registered."""
    return value if isinstance(value, dict) else json.loads(value)


# --------------------------------------------------------------- balances
async def list_physical_warehouses(conn: asyncpg.Connection) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT id, code, name, is_hub
        FROM public.warehouses
        WHERE is_virtual = FALSE
        ORDER BY is_hub DESC, code ASC
        """
    )


async def list_balances(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID | None,
    variant_id: UUID | None,
    q: str | None = None,
    stock_status: str | None = None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    pattern = f"%{q.strip()}%" if q and q.strip() else None
    return await conn.fetch(
        """
        SELECT b.variant_id, b.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
               v.sku, p.name AS product_name, v.color, v.size,
               b.on_hand, b.reserved, b.available,
               COUNT(*) OVER () AS total
        FROM public.inventory_balances b
        JOIN public.warehouses w ON w.id = b.warehouse_id
        JOIN public.product_variants v ON v.id = b.variant_id
        LEFT JOIN public.products p ON p.id = v.product_id
        WHERE ($1::uuid IS NULL OR b.warehouse_id = $1)
          AND ($1::uuid IS NOT NULL OR w.is_virtual = FALSE)
          AND ($2::uuid IS NULL OR b.variant_id = $2)
          AND (
            $3::text IS NULL
            OR v.sku ILIKE $3
            OR COALESCE(p.name, '') ILIKE $3
            OR w.code ILIKE $3
            OR w.name ILIKE $3
          )
          AND (
            $4::text IS NULL
            OR ($4 = 'ALERT' AND b.available < 5)
            OR ($4 = 'LOW_STOCK' AND b.available > 0 AND b.available < 5)
            OR ($4 = 'OUT_OF_STOCK' AND b.available <= 0)
            OR ($4 = 'IN_STOCK' AND b.available >= 5)
          )
        ORDER BY w.is_hub DESC, w.code, v.sku
        LIMIT $5 OFFSET $6
        """,
        warehouse_id,
        variant_id,
        pattern,
        stock_status,
        limit,
        offset,
    )


async def list_transfers(
    conn: asyncpg.Connection,
    *,
    branch_id: UUID | None,
    status: str | None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT t.id, t.transfer_code, t.status, t.note, t.created_at, t.shipped_at, t.received_at,
               t.from_warehouse_id, fw.code AS from_warehouse_code,
               t.to_warehouse_id, tw.code AS to_warehouse_code,
               COUNT(*) OVER () AS total
        FROM public.stock_transfers t
        JOIN public.warehouses fw ON fw.id = t.from_warehouse_id
        JOIN public.warehouses tw ON tw.id = t.to_warehouse_id
        WHERE ($1::uuid IS NULL OR t.from_warehouse_id = $1 OR t.to_warehouse_id = $1)
          AND ($2::text IS NULL OR t.status = $2)
        ORDER BY t.created_at DESC
        LIMIT $3 OFFSET $4
        """,
        branch_id,
        status,
        limit,
        offset,
    )


async def get_transfers_items_batch(
    conn: asyncpg.Connection, transfer_ids: list[UUID]
) -> list[asyncpg.Record]:
    if not transfer_ids:
        return []
    return await conn.fetch(
        """
        SELECT i.transfer_id, i.variant_id, v.sku,
               i.qty_requested, i.qty_shipped, i.qty_received, i.qty_damaged
        FROM public.stock_transfer_items i
        JOIN public.product_variants v ON v.id = i.variant_id
        WHERE i.transfer_id = ANY($1::uuid[])
        ORDER BY v.sku
        """,
        transfer_ids,
    )


# ------------------------------------------------------------- lookups
async def get_warehouses(conn: asyncpg.Connection, ids: list[UUID]) -> list[asyncpg.Record]:
    return await conn.fetch(
        "SELECT id, code, is_virtual FROM public.warehouses WHERE id = ANY($1::uuid[])", ids
    )


async def count_existing_variants(conn: asyncpg.Connection, ids: list[UUID]) -> int:
    return int(
        await conn.fetchval(
            "SELECT COUNT(*) FROM public.product_variants WHERE id = ANY($1::uuid[])", ids
        )
    )


# ------------------------------------------------------------- transfers
async def find_transfer_by_key(conn: asyncpg.Connection, key: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        "SELECT id, from_warehouse_id, to_warehouse_id, created_by "
        "FROM public.stock_transfers WHERE idempotency_key = $1",
        key,
    )


async def insert_transfer(
    conn: asyncpg.Connection,
    *,
    transfer_code: str,
    from_warehouse_id: UUID,
    to_warehouse_id: UUID,
    created_by: UUID,
    note: str,
    idempotency_key: str | None,
) -> UUID:
    row = await conn.fetchrow(
        """
        INSERT INTO public.stock_transfers
            (transfer_code, from_warehouse_id, to_warehouse_id, status,
             created_by, note, idempotency_key)
        VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6)
        RETURNING id
        """,
        transfer_code,
        from_warehouse_id,
        to_warehouse_id,
        created_by,
        note,
        idempotency_key,
    )
    assert row is not None
    return row["id"]


async def insert_transfer_items(
    conn: asyncpg.Connection, transfer_id: UUID, rows: list[tuple[UUID, int]]
) -> None:
    """rows: (variant_id, qty_requested). Shipped/received counters start at 0."""
    await conn.executemany(
        """
        INSERT INTO public.stock_transfer_items
            (transfer_id, variant_id, qty_requested, qty_shipped, qty_received)
        VALUES ($1, $2, $3, 0, 0)
        """,
        [(transfer_id, v, q) for v, q in rows],
    )


async def get_transfer(conn: asyncpg.Connection, transfer_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT t.id, t.transfer_code, t.status, t.note, t.created_at, t.shipped_at, t.received_at,
               t.from_warehouse_id, fw.code AS from_warehouse_code,
               t.to_warehouse_id, tw.code AS to_warehouse_code
        FROM public.stock_transfers t
        JOIN public.warehouses fw ON fw.id = t.from_warehouse_id
        JOIN public.warehouses tw ON tw.id = t.to_warehouse_id
        WHERE t.id = $1
        """,
        transfer_id,
    )


async def get_transfer_items(conn: asyncpg.Connection, transfer_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT i.variant_id, v.sku, i.qty_requested, i.qty_shipped, i.qty_received, i.qty_damaged
        FROM public.stock_transfer_items i
        JOIN public.product_variants v ON v.id = i.variant_id
        WHERE i.transfer_id = $1
        ORDER BY v.sku
        """,
        transfer_id,
    )


# ------------------------------------------------------- atomic RPC calls
async def dispatch_transfer(
    conn: asyncpg.Connection, transfer_id: UUID, actor_id: UUID, items: list[dict[str, Any]] | None
) -> dict[str, Any]:
    payload = json.dumps(items) if items is not None else None
    value = await conn.fetchval(
        "SELECT public.dispatch_stock_transfer_atomic($1, $2, $3::jsonb)",
        transfer_id,
        actor_id,
        payload,
    )
    return _as_dict(value)


async def receive_transfer(
    conn: asyncpg.Connection,
    transfer_id: UUID,
    actor_id: UUID,
    items: list[dict[str, Any]] | None,
    note: str,
) -> dict[str, Any]:
    payload = json.dumps(items) if items is not None else None
    value = await conn.fetchval(
        "SELECT public.receive_stock_transfer_atomic($1, $2, $3::jsonb, $4)",
        transfer_id,
        actor_id,
        payload,
        note,
    )
    return _as_dict(value)


async def adjust_inventory(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID,
    variant_id: UUID,
    delta_qty: int,
    reason_code: str,
    actor_id: UUID,
    note: str,
    idempotency_key: str | None,
) -> dict[str, Any]:
    value = await conn.fetchval(
        "SELECT public.adjust_inventory_atomic($1, $2, $3, $4, $5, $6, $7)",
        warehouse_id,
        variant_id,
        delta_qty,
        reason_code,
        actor_id,
        note,
        idempotency_key,
    )
    return _as_dict(value)
