"""Database repository for catalog module (asyncpg :6543, statement_cache_size=0).

Read-only; no business rules here.
"""

import re
import unicodedata
from uuid import UUID

import asyncpg

_ESCAPE = " ESCAPE '\\'"

_PRODUCT_SORT_SQL: dict[str, str] = {
    "newest": "p.created_at DESC, p.id",
    "price_asc": "v.min_sale ASC, p.id",
    "price_desc": "v.min_sale DESC, p.id",
    "name": "p.name ASC, p.id",
    "best_selling": "COALESCE(sales.sold_qty, 0) DESC, p.created_at DESC, p.id",
    "rating_desc": (
        "COALESCE(rev.avg_rating, 0) DESC, COALESCE(rev.review_count, 0) DESC, "
        "p.created_at DESC, p.id"
    ),
}

_PRIMARY_IMAGE_SQL = """
    (SELECT i.image_key FROM public.product_images i
      WHERE i.product_id = {pid}
      ORDER BY i.is_primary DESC, i.sort_order
      LIMIT 1)
"""


def like_pattern(q: str) -> str:
    """Escape LIKE wildcards in user input and wrap for a contains-search."""
    escaped = (
        unicodedata.normalize("NFC", q.strip())
        .replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
    return f"%{escaped}%"


def word_regex_pattern(q: str) -> str:
    """Build a PostgreSQL POSIX word-boundary regex for accurate short/description search."""
    cleaned = unicodedata.normalize("NFC", q.strip())
    return rf"\m{re.escape(cleaned)}\M"


async def list_products(
    conn: asyncpg.Connection,
    *,
    q: str | None,
    categories: list[str] | None,
    colors: list[str] | None,
    sizes: list[str] | None,
    min_price_vnd: int | None,
    max_price_vnd: int | None,
    sort: str,
    limit: int,
    offset: int,
) -> list[asyncpg.Record]:
    args: list[object] = []

    def arg(value: object) -> str:
        args.append(value)
        return f"${len(args)}"

    where = ["p.is_active"]
    relevance_order_prefix = ""
    if q and q.strip():
        q_norm = unicodedata.normalize("NFC", q.strip())
        word_ph = arg(word_regex_pattern(q_norm))
        if len(q_norm) <= 3:
            # Short queries like "ao"/"áo" must match whole words in title/category/SPU
            # so they do not match substrings like "bảo quản" or "chủ đạo" in descriptions.
            short_cols = ("p.name", "c.name", "p.spu_code")
            parts = [
                f"extensions.unaccent(COALESCE({c}, '')) ~* extensions.unaccent({word_ph})"
                for c in short_cols
            ]
            where.append("(" + " OR ".join(parts) + ")")
            relevance_order_prefix = (
                f"CASE "
                f"WHEN extensions.unaccent(p.name) ~* extensions.unaccent({word_ph}) THEN 3 "
                f"WHEN extensions.unaccent(c.name) ~* extensions.unaccent({word_ph}) THEN 2 "
                f"ELSE 1 END DESC, "
            )
        else:
            like_ph = arg(like_pattern(q_norm))
            parts = [
                f"extensions.unaccent(p.name) ILIKE extensions.unaccent({like_ph}){_ESCAPE}",
                f"extensions.unaccent(c.name) ILIKE extensions.unaccent({like_ph}){_ESCAPE}",
                f"extensions.unaccent(p.spu_code) ILIKE extensions.unaccent({like_ph}){_ESCAPE}",
                (
                    f"extensions.unaccent(COALESCE(p.description, '')) "
                    f"~* extensions.unaccent({word_ph})"
                ),
            ]
            where.append("(" + " OR ".join(parts) + ")")
            relevance_order_prefix = (
                "CASE "
                f"WHEN extensions.unaccent(p.name) ILIKE "
                f"extensions.unaccent({like_ph}){_ESCAPE} THEN 3 "
                f"WHEN extensions.unaccent(c.name) ILIKE "
                f"extensions.unaccent({like_ph}){_ESCAPE} THEN 2 "
                "ELSE 1 END DESC, "
            )
    if categories:
        ph = arg(categories)
        where.append(
            f"(c.slug = ANY({ph}::text[]) OR c.parent_id IN "
            f"(SELECT id FROM public.categories WHERE slug = ANY({ph}::text[])))"
        )

    variant_conds: list[str] = []
    if colors:
        variant_conds.append(f"lower(x.color) = ANY({arg(colors)}::text[])")
    if sizes:
        variant_conds.append(f"lower(x.size) = ANY({arg(sizes)}::text[])")
    if min_price_vnd is not None:
        variant_conds.append(f"x.sale_price >= {arg(min_price_vnd)}")
    if max_price_vnd is not None:
        variant_conds.append(f"x.sale_price <= {arg(max_price_vnd)}")
    if variant_conds:
        where.append(
            "EXISTS (SELECT 1 FROM public.product_variants x "
            "WHERE x.product_id = p.id AND x.is_active AND " + " AND ".join(variant_conds) + ")"
        )

    where_sql = " AND ".join(where)
    base_order_sql = _PRODUCT_SORT_SQL.get(sort, _PRODUCT_SORT_SQL["newest"])
    order_sql = f"{relevance_order_prefix}{base_order_sql}"
    limit_ph = arg(limit)
    offset_ph = arg(offset)
    image_sql = _PRIMARY_IMAGE_SQL.format(pid="p.id")

    extra_joins = ""
    if sort == "best_selling":
        extra_joins = """
    LEFT JOIN (
        SELECT pv.product_id, COALESCE(SUM(mv.units_sold_7d), 0)::bigint AS sold_qty
        FROM public.mv_sku_velocity_7d mv
        JOIN public.product_variants pv ON pv.id = mv.variant_id
        GROUP BY pv.product_id
    ) sales ON sales.product_id = p.id
        """
    elif sort == "rating_desc":
        extra_joins = """
    LEFT JOIN (
        SELECT product_id,
               AVG(rating)::double precision AS avg_rating,
               COUNT(*)::bigint AS review_count
        FROM public.product_reviews
        WHERE is_approved = TRUE
        GROUP BY product_id
    ) rev ON rev.product_id = p.id
        """

    sql = f"""
    WITH v AS (
        SELECT product_id,
               MIN(sale_price) AS min_sale,
               MIN(list_price) AS min_list,
               array_agg(DISTINCT color ORDER BY color) AS colors,
               array_agg(DISTINCT size ORDER BY size) AS sizes
        FROM public.product_variants
        WHERE is_active
        GROUP BY product_id
    )
    SELECT p.id, p.slug, p.name,
           c.slug AS category_slug, c.name AS category_name,
           v.min_sale, v.min_list, v.colors, v.sizes,
           {image_sql} AS image_key,
           COUNT(*) OVER () AS total
    FROM public.products p
    JOIN public.categories c ON c.id = p.category_id
    JOIN v ON v.product_id = p.id{extra_joins}
    WHERE {where_sql}
    ORDER BY {order_sql}
    LIMIT {limit_ph} OFFSET {offset_ph}
    """
    return await conn.fetch(sql, *args)


async def get_product_by_slug(conn: asyncpg.Connection, slug: str) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        SELECT p.id, p.slug, p.spu_code, p.name, p.description,
               c.slug AS category_slug, c.name AS category_name
        FROM public.products p
        JOIN public.categories c ON c.id = p.category_id
        WHERE p.slug = $1 AND p.is_active
        """,
        slug,
    )


async def get_product_images(conn: asyncpg.Connection, product_id: UUID) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT image_key, is_primary
        FROM public.product_images
        WHERE product_id = $1
        ORDER BY is_primary DESC, sort_order
        """,
        product_id,
    )


async def get_product_variants(conn: asyncpg.Connection, product_id: UUID) -> list[asyncpg.Record]:
    # unit_cost is intentionally NOT selected: it must never leave the backend.
    return await conn.fetch(
        """
        SELECT v.id, v.sku, v.ean13, v.color, v.size, v.list_price, v.sale_price,
               COALESCE((
                   SELECT SUM(b.available)
                   FROM public.inventory_balances b
                   JOIN public.warehouses w ON w.id = b.warehouse_id
                   WHERE b.variant_id = v.id AND NOT w.is_virtual
               ), 0)::int AS available
        FROM public.product_variants v
        WHERE v.product_id = $1 AND v.is_active
        ORDER BY v.color, v.size
        """,
        product_id,
    )


async def list_categories(conn: asyncpg.Connection) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT c.id, c.slug, c.name, c.parent_id,
               (SELECT COUNT(*) FROM public.products p
                 WHERE p.category_id = c.id AND p.is_active)::int AS product_count
        FROM public.categories c
        ORDER BY c.name
        """
    )


async def get_variant_by_ean(conn: asyncpg.Connection, ean13: str) -> asyncpg.Record | None:
    image_sql = _PRIMARY_IMAGE_SQL.format(pid="p.id")
    return await conn.fetchrow(
        f"""
        SELECT v.id, v.sku, v.ean13, v.color, v.size, v.list_price, v.sale_price,
               p.id AS product_id, p.slug AS product_slug, p.name AS product_name,
               {image_sql} AS image_key
        FROM public.product_variants v
        JOIN public.products p ON p.id = v.product_id
        WHERE v.ean13 = $1 AND v.is_active AND p.is_active
        """,
        ean13,
    )


async def list_stores(conn: asyncpg.Connection) -> list[asyncpg.Record]:
    return await conn.fetch(
        """
        SELECT id, code, name, is_hub, address, latitude, longitude, opening_hours
        FROM public.warehouses
        WHERE NOT is_virtual
        ORDER BY is_hub ASC, code ASC
        """
    )


async def get_product_store_availability(
    conn: asyncpg.Connection, product_id: UUID
) -> list[asyncpg.Record]:
    """Per-retail-branch available inventory for every active variant of a product."""
    return await conn.fetch(
        """
        SELECT w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
               w.address, w.opening_hours,
               v.id AS variant_id, v.sku, v.color, v.size,
               GREATEST(COALESCE(b.available, 0), 0)::int AS available_qty
        FROM public.warehouses w
        CROSS JOIN public.product_variants v
        LEFT JOIN public.inventory_balances b
          ON b.warehouse_id = w.id AND b.variant_id = v.id
        WHERE NOT w.is_virtual
          AND NOT w.is_hub
          AND v.product_id = $1
          AND v.is_active
        ORDER BY w.code ASC, v.color ASC, v.size ASC
        """,
        product_id,
    )