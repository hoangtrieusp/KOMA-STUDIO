"""Database repository for the inventory module (read paths only in PR-2).

Stock mutations (transfers, adjustments) must go through atomic DB RPCs -- none exist
yet for those flows, see PR notes.
"""

from uuid import UUID

import asyncpg


async def list_balances(
    conn: asyncpg.Connection,
    *,
    warehouse_id: UUID | None,
    variant_id: UUID | None,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT b.variant_id, b.warehouse_id, w.code AS warehouse_code, v.sku,
               b.on_hand, b.reserved, b.available,
               COUNT(*) OVER () AS total
        FROM public.inventory_balances b
        JOIN public.warehouses w ON w.id = b.warehouse_id
        JOIN public.product_variants v ON v.id = b.variant_id
        WHERE ($1::uuid IS NULL OR b.warehouse_id = $1)
          AND ($2::uuid IS NULL OR b.variant_id = $2)
        ORDER BY w.code, v.sku
        LIMIT $3 OFFSET $4
        """,
        warehouse_id,
        variant_id,
        limit,
        offset,
    )