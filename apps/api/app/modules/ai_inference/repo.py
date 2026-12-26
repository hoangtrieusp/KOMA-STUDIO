"""Asyncpg repository for KOMA STUDIO AI Inference (M1-M5)."""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime
from uuid import UUID

import asyncpg

_ASPECT_KEYS = ("chat_lieu", "kieu_dang", "kich_co", "gia_ca", "dich_vu")


class AIInferenceRepo:
    """Parameterized database queries for M1-M5 inference and persistence."""

    def __init__(self, conn: asyncpg.Connection) -> None:
        self._conn = conn

    async def match_products_pgvector(
        self,
        *,
        embedding: list[float],
        limit: int,
        category_slug: str | None = None,
    ) -> list[asyncpg.Record]:
        vec_literal = "[" + ",".join(f"{x:.6f}" for x in embedding) + "]"
        return await self._conn.fetch(
            """
            SELECT
                p.id AS product_id,
                p.name,
                p.slug,
                c.slug AS category_slug,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS price_vnd,
                GREATEST(0.0, LEAST(1.0, 1.0 - (p.embedding <=> $1::vector)))::float8 AS similarity,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS thumbnail_url
            FROM public.products p
            LEFT JOIN public.categories c ON c.id = p.category_id
            WHERE p.is_active = TRUE
              AND p.embedding IS NOT NULL
              AND ($2::text IS NULL OR c.slug = $2)
            ORDER BY p.embedding <=> $1::vector ASC
            LIMIT $3
            """,
            vec_literal,
            category_slug,
            limit,
        )

    async def search_products_lexical(
        self,
        *,
        query: str,
        limit: int,
        category_slug: str | None = None,
    ) -> list[asyncpg.Record]:
        q_norm = unicodedata.normalize("NFC", query.strip())
        if not q_norm:
            return []
        like_pattern = f"%{q_norm}%"
        word_regex = rf"\m{re.escape(q_norm)}\M"
        if len(q_norm) <= 3:
            match_sql = """
                  extensions.unaccent(p.name) ~* extensions.unaccent($5)
                  OR extensions.unaccent(COALESCE(c.name, '')) ~* extensions.unaccent($5)
            """
        else:
            match_sql = """
                  extensions.unaccent(p.name) ILIKE extensions.unaccent($2)
                  OR extensions.unaccent(COALESCE(c.name, '')) ILIKE extensions.unaccent($2)
                  OR extensions.unaccent(COALESCE(p.description, '')) ~* extensions.unaccent($5)
            """
        return await self._conn.fetch(
            f"""
            SELECT
                p.id AS product_id,
                p.name,
                p.slug,
                c.slug AS category_slug,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS price_vnd,
                CASE
                    WHEN LOWER(extensions.unaccent(p.name))
                         = LOWER(extensions.unaccent($1)) THEN 1.0
                    WHEN extensions.unaccent(p.name) ILIKE extensions.unaccent($2) THEN 0.85
                    WHEN extensions.unaccent(COALESCE(c.name, ''))
                         ILIKE extensions.unaccent($2) THEN 0.72
                    ELSE 0.55
                END::float8 AS similarity,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS thumbnail_url
            FROM public.products p
            LEFT JOIN public.categories c ON c.id = p.category_id
            WHERE p.is_active = TRUE
              AND ($3::text IS NULL OR c.slug = $3)
              AND ({match_sql})
            ORDER BY similarity DESC, p.created_at DESC
            LIMIT $4
            """,
            q_norm,
            like_pattern,
            category_slug,
            limit,
            word_regex,
        )

    async def fetch_trending_products(self, *, limit: int) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                p.id AS product_id,
                p.name,
                p.slug,
                c.slug AS category_slug,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS price_vnd,
                0.5::float8 AS similarity,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS thumbnail_url
            FROM public.products p
            LEFT JOIN public.categories c ON c.id = p.category_id
            LEFT JOIN (
                SELECT pv.product_id, SUM(v.units_sold_7d)::int AS vel_7d
                FROM public.mv_sku_velocity_7d v
                JOIN public.product_variants pv ON pv.id = v.variant_id
                GROUP BY pv.product_id
            ) vel ON vel.product_id = p.id
            WHERE p.is_active = TRUE
            ORDER BY COALESCE(vel.vel_7d, 0) DESC, p.created_at DESC
            LIMIT $1
            """,
            limit,
        )

    async def fetch_product_basic(self, *, product_id: UUID) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                p.id,
                p.name,
                p.category_id,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS base_price_vnd
            FROM public.products p
            WHERE p.id = $1
            """,
            product_id,
        )

    async def fetch_category_median_velocity_7d(self, *, category_id: UUID) -> int:
        val = await self._conn.fetchval(
            """
            WITH per_prod AS (
                SELECT p.id, COALESCE(SUM(v.units_sold_7d), 0)::float8 AS units_7d
                FROM public.products p
                LEFT JOIN public.product_variants pv ON pv.product_id = p.id
                LEFT JOIN public.mv_sku_velocity_7d v ON v.variant_id = pv.id
                WHERE p.category_id = $1 AND p.is_active = TRUE
                GROUP BY p.id
            )
            SELECT COALESCE(
                ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY units_7d)),
                0
            )::int
            FROM per_prod
            WHERE units_7d > 0
            """,
            category_id,
        )
        return int(val or 0)

    async def fetch_product_category_slugs(self, *, product_ids: list[UUID]) -> set[str]:
        if not product_ids:
            return set()
        rows = await self._conn.fetch(
            """
            SELECT DISTINCT c.slug AS category_slug
            FROM public.products p
            JOIN public.categories c ON c.id = p.category_id
            WHERE p.id = ANY($1::uuid[])
              AND c.slug IS NOT NULL
            """,
            product_ids,
        )
        return {str(r["category_slug"]) for r in rows if r["category_slug"]}

    async def fetch_m2_batch_insight(self, *, product_id: UUID) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT payload, model_version, scored_at, explanation_json
            FROM public.ai_insights
            WHERE insight_type = 'm2_forecast'
              AND target_id = $1
              AND is_latest = TRUE
            ORDER BY scored_at DESC NULLS LAST, created_at DESC
            LIMIT 1
            """,
            product_id,
        )

    async def fetch_product_velocity_7d(self, *, product_id: UUID) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT COALESCE(SUM(v.units_sold_7d), 0)::int AS units_sold_7d
            FROM public.mv_sku_velocity_7d v
            JOIN public.product_variants pv ON pv.id = v.variant_id
            WHERE pv.product_id = $1
            """,
            product_id,
        )

    async def fetch_recsys_fallback(
        self,
        *,
        warehouse_code: str,
        anchor_product_ids: list[UUID],
        exclude_product_ids: list[UUID],
        limit: int,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH anchor_cats AS (
                SELECT DISTINCT category_id
                FROM public.products
                WHERE id = ANY($2::uuid[])
            ),
            stock_by_product AS (
                SELECT
                    pv.product_id,
                    COALESCE(SUM(GREATEST(0, inv.available)), 0)::int
                        AS available_qty
                FROM public.product_variants pv
                JOIN public.inventory_balances inv ON inv.variant_id = pv.id
                JOIN public.warehouses w ON w.id = inv.warehouse_id
                WHERE w.code = $1
                GROUP BY pv.product_id
            ),
            vel_by_product AS (
                SELECT pv.product_id, COALESCE(SUM(v.units_sold_7d), 0)::int AS vel_7d
                FROM public.mv_sku_velocity_7d v
                JOIN public.product_variants pv ON pv.id = v.variant_id
                GROUP BY pv.product_id
            )
            SELECT
                p.id AS product_id,
                p.name,
                p.slug,
                c.slug AS category_slug,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS price_vnd,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS thumbnail_url,
                COALESCE(st.available_qty, 0)::int AS available_qty
            FROM public.products p
            LEFT JOIN public.categories c ON c.id = p.category_id
            LEFT JOIN stock_by_product st ON st.product_id = p.id
            LEFT JOIN vel_by_product vel ON vel.product_id = p.id
            WHERE p.is_active = TRUE
              AND NOT (p.id = ANY($3::uuid[]))
            ORDER BY
                CASE WHEN p.category_id IN (SELECT category_id FROM anchor_cats) THEN 0 ELSE 1 END,
                CASE WHEN COALESCE(st.available_qty, 0) > 0 THEN 0 ELSE 1 END,
                COALESCE(vel.vel_7d, 0) DESC,
                p.created_at DESC
            LIMIT $4
            """,
            warehouse_code,
            anchor_product_ids,
            exclude_product_ids,
            limit,
        )

    async def fetch_products_by_ids_with_stock(
        self,
        *,
        warehouse_code: str,
        product_ids: list[UUID],
    ) -> list[asyncpg.Record]:
        if not product_ids:
            return []
        return await self._conn.fetch(
            """
            WITH stock_by_product AS (
                SELECT
                    pv.product_id,
                    COALESCE(SUM(GREATEST(0, inv.available)), 0)::int AS available_qty
                FROM public.product_variants pv
                JOIN public.inventory_balances inv ON inv.variant_id = pv.id
                JOIN public.warehouses w ON w.id = inv.warehouse_id
                WHERE w.code = $1
                  AND pv.product_id = ANY($2::uuid[])
                GROUP BY pv.product_id
            )
            SELECT
                p.id AS product_id,
                p.name,
                p.slug,
                c.slug AS category_slug,
                COALESCE(
                    (
                        SELECT MIN(COALESCE(pv.sale_price, pv.list_price))
                        FROM public.product_variants pv
                        WHERE pv.product_id = p.id AND pv.is_active = TRUE
                    ),
                    0
                )::int AS price_vnd,
                (
                    SELECT pi.image_key
                    FROM public.product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.is_primary DESC, pi.sort_order ASC
                    LIMIT 1
                ) AS thumbnail_url,
                COALESCE(st.available_qty, 0)::int AS available_qty
            FROM public.products p
            LEFT JOIN public.categories c ON c.id = p.category_id
            LEFT JOIN stock_by_product st ON st.product_id = p.id
            WHERE p.is_active = TRUE
              AND p.id = ANY($2::uuid[])
            """,
            warehouse_code,
            product_ids,
        )

    async def fetch_m4_rolling_features(
        self,
        *,
        as_of: datetime,
        user_id: UUID | None,
        ip_hmac: str | None,
        addr_hmac: str | None,
        cashier_id: UUID | None,
        discount_amount_vnd: int,
    ) -> dict[str, float]:
        features: dict[str, float] = {
            "ip_prior_orders_30d": 0.0,
            "addr_prior_unique_users_30d": 0.0,
            "order_disc_peer_zscore": 0.0,
            "user_orders_10m": 0.0,
            "user_burst_10m_same_discount": 0.0,
            "ip_users_10m": 0.0,
        }
        if user_id is not None:
            cnt_10m = await self._conn.fetchval(
                """
                SELECT COUNT(*)::int
                FROM public.orders
                WHERE user_id = $1
                  AND created_at >= ($2::timestamptz - INTERVAL '10 minutes')
                  AND created_at <= $2::timestamptz
                """,
                user_id,
                as_of,
            )
            features["user_orders_10m"] = float(cnt_10m or 0)
        if ip_hmac:
            cnt_ip_30d = await self._conn.fetchval(
                """
                SELECT COUNT(*)::int
                FROM public.orders
                WHERE client_ip_hmac = $1
                  AND created_at >= ($2::timestamptz - INTERVAL '30 days')
                  AND created_at <= $2::timestamptz
                """,
                ip_hmac,
                as_of,
            )
            features["ip_prior_orders_30d"] = float(cnt_ip_30d or 0)
        if addr_hmac:
            cnt_addr_users = await self._conn.fetchval(
                """
                SELECT COUNT(DISTINCT user_id)::int
                FROM public.orders
                WHERE shipping_address_hmac = $1
                  AND created_at >= ($2::timestamptz - INTERVAL '30 days')
                  AND created_at <= $2::timestamptz
                """,
                addr_hmac,
                as_of,
            )
            features["addr_prior_unique_users_30d"] = float(cnt_addr_users or 0)
        if cashier_id is not None and discount_amount_vnd > 0:
            stats = await self._conn.fetchrow(
                """
                SELECT
                    COALESCE(AVG(discount_vnd), 0)::float8 AS avg_disc,
                    COALESCE(STDDEV_POP(discount_vnd), 0)::float8 AS std_disc
                FROM public.orders
                WHERE created_by = $1
                  AND channel = 'POS'
                  AND created_at >= ($2::timestamptz - INTERVAL '30 days')
                """,
                cashier_id,
                as_of,
            )
            if stats:
                avg_d = float(stats["avg_disc"])
                std_d = float(stats["std_disc"])
                if std_d > 0:
                    features["order_disc_peer_zscore"] = round(
                        (discount_amount_vnd - avg_d) / std_d, 4
                    )
        return features

    async def insert_anomaly_alert_idempotent(
        self,
        *,
        entity_type: str,
        entity_id: UUID,
        warehouse_id: UUID | None,
        anomaly_type: str,
        severity: str,
        score: float,
        model_version: str,
        explanation_json: dict[str, object],
    ) -> tuple[UUID, bool]:
        existing = await self._conn.fetchrow(
            """
            SELECT id
            FROM public.anomaly_alerts
            WHERE entity_type = $1
              AND entity_id = $2
              AND anomaly_type = $3
              AND status IN ('OPEN', 'REVIEWING')
              AND created_at >= (NOW() - INTERVAL '24 hours')
            ORDER BY created_at DESC
            LIMIT 1
            """,
            entity_type,
            entity_id,
            anomaly_type,
        )
        if existing is not None:
            return existing["id"], False

        inserted = await self._conn.fetchrow(
            """
            INSERT INTO public.anomaly_alerts (
                entity_type,
                entity_id,
                warehouse_id,
                anomaly_type,
                severity,
                score,
                status,
                model_version,
                scored_at,
                explanation_json
            )
            VALUES ($1, $2, $3, $4, $5, $6, 'OPEN', $7, NOW(), $8::jsonb)
            RETURNING id
            """,
            entity_type,
            entity_id,
            warehouse_id,
            anomaly_type,
            severity,
            score,
            model_version,
            json.dumps(explanation_json, ensure_ascii=False),
        )
        assert inserted is not None
        return inserted["id"], True

    async def fetch_alert_by_id(self, *, alert_id: UUID) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                id,
                entity_type,
                entity_id,
                warehouse_id,
                anomaly_type,
                severity,
                score::float8 AS score,
                status,
                reviewed_by,
                reviewed_at
            FROM public.anomaly_alerts
            WHERE id = $1
            """,
            alert_id,
        )

    async def update_alert_status(
        self,
        *,
        alert_id: UUID,
        new_status: str,
        reviewed_by: UUID | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            UPDATE public.anomaly_alerts
            SET status = $2,
                reviewed_by = $3,
                reviewed_at = NOW()
            WHERE id = $1
            RETURNING
                id,
                entity_type,
                entity_id,
                warehouse_id,
                anomaly_type,
                severity,
                score::float8 AS score,
                status,
                reviewed_by,
                reviewed_at
            """,
            alert_id,
            new_status,
            reviewed_by,
        )

    async def upsert_absa_and_recompute_qc(
        self,
        *,
        review_id: UUID,
        product_id: UUID,
        model_version: str,
        class_ids: dict[str, int],
        calibrated_probs: dict[str, dict[str, float]],
        evidence_spans: dict[str, list[dict[str, object]]],
        has_uncertainty: bool,
    ) -> None:
        await self._conn.execute(
            """
            INSERT INTO public.review_absa_predictions (
                review_id,
                product_id,
                model_version,
                chat_lieu_cls,
                kieu_dang_cls,
                kich_co_cls,
                gia_ca_cls,
                dich_vu_cls,
                calibrated_probs,
                evidence_spans,
                has_uncertainty,
                updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, NOW())
            ON CONFLICT (review_id) DO UPDATE SET
                product_id = EXCLUDED.product_id,
                model_version = EXCLUDED.model_version,
                chat_lieu_cls = EXCLUDED.chat_lieu_cls,
                kieu_dang_cls = EXCLUDED.kieu_dang_cls,
                kich_co_cls = EXCLUDED.kich_co_cls,
                gia_ca_cls = EXCLUDED.gia_ca_cls,
                dich_vu_cls = EXCLUDED.dich_vu_cls,
                calibrated_probs = EXCLUDED.calibrated_probs,
                evidence_spans = EXCLUDED.evidence_spans,
                has_uncertainty = EXCLUDED.has_uncertainty,
                updated_at = NOW()
            """,
            review_id,
            product_id,
            model_version,
            int(class_ids.get("chat_lieu", 0)),
            int(class_ids.get("kieu_dang", 0)),
            int(class_ids.get("kich_co", 0)),
            int(class_ids.get("gia_ca", 0)),
            int(class_ids.get("dich_vu", 0)),
            json.dumps(calibrated_probs, ensure_ascii=False),
            json.dumps(evidence_spans, ensure_ascii=False),
            has_uncertainty,
        )

        for aspect_key in _ASPECT_KEYS:
            col = f"{aspect_key}_cls"
            await self._conn.execute(
                f"""
                WITH agg AS (
                    SELECT
                        COUNT(*) FILTER (WHERE rap.{col} IN (1, 2, 3))::int AS n_active,
                        COUNT(*) FILTER (WHERE rap.{col} = 1)::int AS n_neg,
                        COUNT(*) FILTER (WHERE rap.{col} = 2)::int AS n_neu,
                        COUNT(*) FILTER (WHERE rap.{col} = 3)::int AS n_pos
                    FROM public.review_absa_predictions rap
                    JOIN public.product_reviews pr ON pr.id = rap.review_id
                    WHERE rap.product_id = $1
                      AND pr.is_approved = TRUE
                ),
                calc AS (
                    SELECT
                        n_active,
                        n_neg,
                        n_neu,
                        n_pos,
                        ((n_neg + 1.0) / (n_active + 10.0))::real AS eb_neg_rate
                    FROM agg
                )
                INSERT INTO public.product_aspect_qc_summary (
                    product_id,
                    aspect_key,
                    n_active,
                    n_neg,
                    n_neu,
                    n_pos,
                    eb_neg_rate,
                    qc_alert_level,
                    updated_at
                )
                SELECT
                    $1,
                    $2,
                    n_active,
                    n_neg,
                    n_neu,
                    n_pos,
                    eb_neg_rate,
                    CASE
                        WHEN n_active >= 5 AND eb_neg_rate >= 0.30 THEN 'HIGH'
                        WHEN n_active >= 3 AND eb_neg_rate >= 0.18 THEN 'MEDIUM'
                        ELSE 'OK'
                    END,
                    NOW()
                FROM calc
                ON CONFLICT (product_id, aspect_key) DO UPDATE SET
                    n_active = EXCLUDED.n_active,
                    n_neg = EXCLUDED.n_neg,
                    n_neu = EXCLUDED.n_neu,
                    n_pos = EXCLUDED.n_pos,
                    eb_neg_rate = EXCLUDED.eb_neg_rate,
                    qc_alert_level = EXCLUDED.qc_alert_level,
                    updated_at = NOW()
                """,
                product_id,
                aspect_key,
            )
