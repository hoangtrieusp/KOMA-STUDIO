import io
import logging
from pathlib import Path

import polars as pl
import psycopg
from psycopg import sql as psql

from scripts.data_pipeline.config import PROCESSED_DIR, WINDOW_END_DATE, PipelineEnv

LOGGER = logging.getLogger("koma.data_pipeline.loader")

LOAD_ORDER: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("public", "categories", ("id", "slug", "name", "parent_id", "created_at")),
    (
        "public",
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
            "license_tier",
            "source_adapter",
            "external_ref",
            "created_at",
        ),
    ),
    (
        "public",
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
    (
        "public",
        "product_images",
        ("id", "product_id", "variant_id", "image_key", "image_role", "sort_order", "is_primary"),
    ),
    (
        "public",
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
    ("public", "consent_logs", ("id", "user_id", "purpose", "granted", "ip_hmac", "created_at")),
    (
        "public",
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
    (
        "public",
        "cms_banners",
        ("id", "title", "image_key", "target_url", "start_at", "end_at", "is_active"),
    ),
    (
        "public",
        "stock_transfers",
        ("id", "from_warehouse_id", "to_warehouse_id", "status", "created_by", "created_at"),
    ),
    (
        "public",
        "transfer_discrepancies",
        ("id", "transfer_id", "variant_id", "qty_diff", "note", "created_at"),
    ),
    (
        "public",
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
        "public",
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
        "public",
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
        "public",
        "payment_ledger",
        ("id", "order_id", "attempt_id", "entry_type", "signed_amount_vnd", "created_at"),
    ),
    (
        "public",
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
        "public",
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
    (
        "public",
        "inventory_balances",
        ("variant_id", "warehouse_id", "on_hand", "reserved", "updated_at"),
    ),
    (
        "public",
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
        "public",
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
            "event_source",
            "created_at",
        ),
    ),
    (
        "public",
        "daily_funnel_agg",
        (
            "event_date",
            "source_surface",
            "event_source",
            "views_cnt",
            "atc_cnt",
            "checkout_cnt",
            "purchase_cnt",
            "updated_at",
        ),
    ),
    ("public", "carts", ("id", "user_id", "session_token", "items_json", "updated_at")),
    (
        "public",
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
        "public",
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
    (
        "ml_eval",
        "anomaly_ground_truth",
        (
            "id",
            "entity_type",
            "entity_id",
            "anomaly_type",
            "is_anomaly",
            "is_hard_negative",
            "severity",
            "metadata",
            "created_at",
        ),
    ),
    (
        "ml_eval",
        "recsys_eval_splits",
        ("order_id", "user_id", "split", "event_ts"),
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


def _parquet_path_for(schema: str, table: str) -> Path:
    fname = f"{table}.parquet" if schema == "public" else f"{schema}_{table}.parquet"
    return PROCESSED_DIR / fname


def _copy_parquet(
    cur: psycopg.Cursor,
    schema: str,
    table: str,
    cols: tuple[str, ...],
    path: Path,
) -> int:
    df = pl.read_parquet(path)
    if len(df) == 0:
        return 0
    df = df.select(list(cols))
    str_cols = [c for c, dt in zip(df.columns, df.dtypes, strict=True) if dt == pl.String]
    if str_cols:
        df = df.with_columns([pl.col(c).str.replace_all("\x00", "") for c in str_cols])
    buf = io.BytesIO()
    df.write_csv(buf, include_header=False, null_value="\\N")
    csv_bytes = buf.getvalue()
    stmt = psql.SQL("COPY {}.{} ({}) FROM STDIN WITH (FORMAT csv, NULL '\\N', FREEZE true)").format(
        psql.Identifier(schema),
        psql.Identifier(table),
        psql.SQL(", ").join(psql.Identifier(c) for c in cols),
    )
    with cur.copy(stmt) as copy:
        copy.write(csv_bytes)
    return len(df)


def bulk_load_supabase(env: PipelineEnv) -> dict[str, int]:
    loaded: dict[str, int] = {}
    truncate_targets: list[psql.Composable] = [
        psql.SQL("public.anomaly_alerts"),
        psql.SQL("public.refresh_tokens"),
        psql.SQL("public.stock_transfer_items"),
        psql.SQL("public.return_exchange_items"),
        psql.SQL("public.voucher_redemptions"),
        psql.SQL("public.ai_insights"),
    ]
    truncate_targets.extend(
        psql.SQL("{}.{}").format(psql.Identifier(s), psql.Identifier(t))
        for s, t, _ in reversed(LOAD_ORDER)
    )
    truncate_stmt = psql.SQL("TRUNCATE TABLE {} CASCADE").format(
        psql.SQL(", ").join(truncate_targets)
    )

    with psycopg.connect(env.dsn_session, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("SET LOCAL app.allow_audit_truncate = 'on'")
            cur.execute(truncate_stmt)
            for schema, table, cols in LOAD_ORDER:
                path = _parquet_path_for(schema, table)
                count = _copy_parquet(cur, schema, table, cols, path)
                loaded[f"{schema}.{table}"] = count
                LOGGER.info("Loaded %s.%s (%d rows)", schema, table, count)
            cur.execute(
                "UPDATE public.bi_refresh_state SET refreshed_until_date = %s, updated_at = NOW()",
                (WINDOW_END_DATE,),
            )
            # Refresh all materialized views in public schema
            cur.execute(
                "SELECT matviewname FROM pg_matviews "
                "WHERE schemaname = 'public' ORDER BY matviewname"
            )
            mvs = [r[0] for r in cur.fetchall()]
            for mv in mvs:
                cur.execute(
                    psql.SQL("REFRESH MATERIALIZED VIEW public.{}").format(psql.Identifier(mv))
                )
                LOGGER.info("Refreshed MV public.%s", mv)
        conn.commit()

    with psycopg.connect(env.dsn_session, autocommit=True) as conn:
        with conn.cursor() as cur:
            for schema, table, _ in LOAD_ORDER:
                cur.execute(
                    psql.SQL("VACUUM ANALYZE {}.{}").format(
                        psql.Identifier(schema), psql.Identifier(table)
                    )
                )
    LOGGER.info("Bulk load committed, MVs refreshed, and scoped VACUUM ANALYZE completed")
    return loaded
