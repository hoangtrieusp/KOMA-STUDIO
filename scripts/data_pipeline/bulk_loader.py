import io
import logging
from pathlib import Path

import polars as pl
import psycopg
from psycopg import sql as psql

from scripts.data_pipeline.config import PROCESSED_DIR, WINDOW_END_DATE, PipelineEnv

LOGGER = logging.getLogger("koma.data_pipeline.loader")

LOAD_ORDER: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("categories", ("id", "slug", "name", "parent_id", "created_at")),
    (
        "products",
        (
            "id",
            "category_id",
            "spu_code",
            "slug",
            "name",
            "description",
            "embedding_model_version",
            "is_active",
            "created_at",
        ),
    ),
    (
        "product_variants",
        (
            "id",
            "product_id",
            "sku",
            "ean13",
            "color",
            "size",
            "list_price",
            "sale_price",
            "unit_cost",
            "vat_rate",
            "is_active",
            "created_at",
        ),
    ),
    ("product_images", ("id", "product_id", "image_key", "sort_order", "is_primary")),
    (
        "users",
        (
            "id",
            "email",
            "phone_hmac",
            "password_hash",
            "full_name",
            "role",
            "branch_id",
            "is_anonymized",
            "anonymized_at",
            "created_at",
        ),
    ),
    ("consent_logs", ("id", "user_id", "purpose", "granted", "ip_hmac", "created_at")),
    (
        "vouchers",
        (
            "id",
            "code",
            "discount_type",
            "discount_value",
            "min_order_vnd",
            "start_at",
            "end_at",
            "is_active",
        ),
    ),
    ("cms_banners", ("id", "title", "image_key", "target_url", "start_at", "end_at", "is_active")),
    (
        "stock_transfers",
        ("id", "from_warehouse_id", "to_warehouse_id", "status", "created_by", "created_at"),
    ),
    (
        "transfer_discrepancies",
        ("id", "transfer_id", "variant_id", "qty_diff", "note", "created_at"),
    ),
    (
        "orders",
        (
            "id",
            "order_code",
            "user_id",
            "channel",
            "fulfillment_method",
            "warehouse_id",
            "cashier_id",
            "status",
            "payment_status",
            "subtotal_vnd",
            "discount_amount",
            "shipping_fee_vnd",
            "platform_fee_vnd",
            "platform_tax_withheld_vnd",
            "total_vnd",
            "shipping_recipient",
            "shipping_address",
            "ip_hmac",
            "created_at",
        ),
    ),
    (
        "order_items",
        (
            "id",
            "order_id",
            "variant_id",
            "qty",
            "unit_price",
            "unit_cost",
            "vat_rate",
            "vat_amount",
            "voucher_discount_allocated",
        ),
    ),
    (
        "payment_attempts",
        (
            "id",
            "order_id",
            "provider",
            "payos_order_code",
            "idempotency_key",
            "amount_vnd",
            "status",
            "created_at",
        ),
    ),
    (
        "payment_ledger",
        ("id", "order_id", "attempt_id", "entry_type", "signed_amount_vnd", "created_at"),
    ),
    (
        "returns_exchanges",
        (
            "id",
            "order_id",
            "processed_by",
            "branch_warehouse_id",
            "is_defective",
            "refund_vnd",
            "status",
            "created_at",
        ),
    ),
    (
        "inventory_ledger",
        (
            "id",
            "variant_id",
            "warehouse_id",
            "delta_on_hand",
            "delta_reserved",
            "reason",
            "ref_id",
            "created_at",
        ),
    ),
    ("inventory_balances", ("variant_id", "warehouse_id", "on_hand", "reserved", "updated_at")),
    (
        "product_reviews",
        (
            "id",
            "product_id",
            "user_id",
            "order_id",
            "rating",
            "comment",
            "verified_purchase",
            "is_approved",
            "created_at",
        ),
    ),
    (
        "user_events",
        (
            "id",
            "user_id",
            "session_id",
            "event_type",
            "source_surface",
            "rec_request_id",
            "variant_id",
            "ip_hmac",
            "created_at",
        ),
    ),
    ("carts", ("id", "user_id", "session_token", "items_json", "updated_at")),
    (
        "stock_reservations",
        (
            "id",
            "variant_id",
            "warehouse_id",
            "order_id",
            "qty",
            "status",
            "expires_at",
            "created_at",
        ),
    ),
    (
        "audit_events",
        (
            "id",
            "actor_id",
            "action",
            "entity_type",
            "entity_id",
            "payload",
            "prev_hash",
            "event_hash",
            "created_at",
        ),
    ),
)


def fetch_warehouse_ids(env: PipelineEnv) -> dict[str, str]:
    with psycopg.connect(env.dsn_session) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT code, id::text FROM public.warehouses")
            rows = cur.fetchall()
    mapping = {code: wid for code, wid in rows}
    if len(mapping) < 8:
        raise RuntimeError(f"Expected 8 static warehouses, found {len(mapping)}")
    return mapping


def _copy_parquet(cur: psycopg.Cursor, table: str, cols: tuple[str, ...], path: Path) -> int:
    df = pl.read_parquet(path).select(list(cols))
    buf = io.BytesIO()
    df.write_csv(buf, include_header=False, null_value="")
    csv_bytes = buf.getvalue()
    stmt = psql.SQL(
        "COPY public.{} ({}) FROM STDIN WITH (FORMAT csv, NULL '', FREEZE true)"
    ).format(
        psql.Identifier(table),
        psql.SQL(", ").join(psql.Identifier(c) for c in cols),
    )
    with cur.copy(stmt) as copy:
        copy.write(csv_bytes)
    return len(df)


def bulk_load_supabase(env: PipelineEnv) -> dict[str, int]:
    loaded: dict[str, int] = {}
    truncate_targets = [
        psql.SQL("public.{}").format(psql.Identifier(t)) for t, _ in reversed(LOAD_ORDER)
    ]
    truncate_targets.append(psql.SQL("public.{}").format(psql.Identifier("ai_insights")))
    truncate_stmt = psql.SQL("TRUNCATE TABLE {}").format(psql.SQL(", ").join(truncate_targets))
    with psycopg.connect(env.dsn_session, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(truncate_stmt)
            for table, cols in LOAD_ORDER:
                path = PROCESSED_DIR / f"{table}.parquet"
                count = _copy_parquet(cur, table, cols, path)
                loaded[table] = count
                LOGGER.info("Loaded public.%s (%d rows)", table, count)
            cur.execute(
                "UPDATE public.bi_refresh_state SET refreshed_until_date = %s, updated_at = NOW()",
                (WINDOW_END_DATE,),
            )
        conn.commit()

    with psycopg.connect(env.dsn_session, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("VACUUM ANALYZE")
    LOGGER.info("Bulk load committed and VACUUM ANALYZE completed")
    return loaded
