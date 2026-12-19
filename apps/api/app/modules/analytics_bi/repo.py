"""Parameterized asyncpg queries for KOMA STUDIO Analytics & BI."""

from __future__ import annotations

from datetime import date

import asyncpg


class AnalyticsBIRepo:
    def __init__(self, conn: asyncpg.Connection) -> None:
        self._conn = conn

    async def fetch_revenue_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COALESCE(SUM(order_count), 0)::bigint AS order_count,
                COALESCE(SUM(gross_subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                COALESCE(SUM(discount_total_vnd), 0)::bigint AS discount_total_vnd,
                COALESCE(SUM(gross_revenue_vnd), 0)::bigint AS gross_revenue_vnd
            FROM public.mv_daily_channel_revenue
            WHERE ($1::date IS NULL OR revenue_date >= $1::date)
              AND ($2::date IS NULL OR revenue_date <= $2::date)
              AND ($3::text IS NULL OR channel = $3::text)
            """,
            start_date,
            end_date,
            channel,
        )

    async def fetch_branch_margin_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        warehouse_code: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COALESCE(SUM(m.net_revenue_vnd), 0)::bigint AS net_revenue_vnd,
                COALESCE(SUM(m.cogs_vnd), 0)::bigint AS cogs_vnd
            FROM public.mv_branch_margin_daily m
            INNER JOIN public.warehouses w ON w.id = m.warehouse_id
            WHERE ($1::date IS NULL OR m.order_date >= $1::date)
              AND ($2::date IS NULL OR m.order_date <= $2::date)
              AND ($3::text IS NULL OR w.code = $3::text)
            """,
            start_date,
            end_date,
            warehouse_code,
        )

    async def fetch_marketplace_payout_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COALESCE(SUM(gross_vnd), 0)::bigint AS gross_vnd,
                COALESCE(SUM(fee_vnd), 0)::bigint AS fee_vnd,
                COALESCE(SUM(tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd,
                COALESCE(SUM(net_payout_vnd), 0)::bigint AS net_payout_vnd
            FROM public.mv_marketplace_payout_daily
            WHERE ($1::date IS NULL OR order_date >= $1::date)
              AND ($2::date IS NULL OR order_date <= $2::date)
              AND ($3::text IS NULL OR channel = $3::text)
            """,
            start_date,
            end_date,
            channel,
        )

    async def fetch_daily_revenue_series(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                revenue_date,
                COALESCE(SUM(order_count), 0)::bigint AS order_count,
                COALESCE(SUM(gross_subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                COALESCE(SUM(discount_total_vnd), 0)::bigint AS discount_total_vnd,
                COALESCE(SUM(gross_revenue_vnd), 0)::bigint AS gross_revenue_vnd
            FROM public.mv_daily_channel_revenue
            WHERE ($1::date IS NULL OR revenue_date >= $1::date)
              AND ($2::date IS NULL OR revenue_date <= $2::date)
              AND ($3::text IS NULL OR channel = $3::text)
            GROUP BY revenue_date
            ORDER BY revenue_date ASC
            """,
            start_date,
            end_date,
            channel,
        )

    async def fetch_channel_breakdown(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH rev AS (
                SELECT
                    channel,
                    COALESCE(SUM(order_count), 0)::bigint AS order_count,
                    COALESCE(SUM(gross_subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                    COALESCE(SUM(discount_total_vnd), 0)::bigint AS discount_total_vnd,
                    COALESCE(SUM(gross_revenue_vnd), 0)::bigint AS gross_revenue_vnd
                FROM public.mv_daily_channel_revenue
                WHERE ($1::date IS NULL OR revenue_date >= $1::date)
                  AND ($2::date IS NULL OR revenue_date <= $2::date)
                  AND ($3::text IS NULL OR channel = $3::text)
                GROUP BY channel
            ),
            payout AS (
                SELECT
                    channel,
                    COALESCE(SUM(fee_vnd), 0)::bigint AS fee_vnd,
                    COALESCE(SUM(tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd,
                    COALESCE(SUM(net_payout_vnd), 0)::bigint AS net_payout_vnd
                FROM public.mv_marketplace_payout_daily
                WHERE ($1::date IS NULL OR order_date >= $1::date)
                  AND ($2::date IS NULL OR order_date <= $2::date)
                  AND ($3::text IS NULL OR channel = $3::text)
                GROUP BY channel
            )
            SELECT
                COALESCE(r.channel, p.channel) AS channel,
                COALESCE(r.order_count, 0)::bigint AS order_count,
                COALESCE(r.gross_subtotal_vnd, 0)::bigint AS gross_subtotal_vnd,
                COALESCE(r.discount_total_vnd, 0)::bigint AS discount_total_vnd,
                COALESCE(r.gross_revenue_vnd, 0)::bigint AS gross_revenue_vnd,
                COALESCE(p.fee_vnd, 0)::bigint AS fee_vnd,
                COALESCE(p.tax_withheld_vnd, 0)::bigint AS tax_withheld_vnd,
                COALESCE(p.net_payout_vnd, 0)::bigint AS net_payout_vnd
            FROM rev r
            FULL OUTER JOIN payout p ON p.channel = r.channel
            ORDER BY gross_revenue_vnd DESC, channel ASC
            """,
            start_date,
            end_date,
            channel,
        )

    async def fetch_branch_breakdown(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        warehouse_code: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                w.id AS warehouse_id,
                w.code AS warehouse_code,
                w.name AS warehouse_name,
                COALESCE(w.is_hub, FALSE) AS is_hub,
                COALESCE(SUM(m.net_revenue_vnd), 0)::bigint AS net_revenue_vnd,
                COALESCE(SUM(m.cogs_vnd), 0)::bigint AS cogs_vnd
            FROM public.mv_branch_margin_daily m
            INNER JOIN public.warehouses w ON w.id = m.warehouse_id
            WHERE ($1::date IS NULL OR m.order_date >= $1::date)
              AND ($2::date IS NULL OR m.order_date <= $2::date)
              AND ($3::text IS NULL OR w.code = $3::text)
            GROUP BY w.id, w.code, w.name, w.is_hub
            ORDER BY net_revenue_vnd DESC, w.code ASC
            """,
            start_date,
            end_date,
            warehouse_code,
        )

    async def fetch_cohort_series(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                cohort_month,
                COALESCE(customer_count, 0)::bigint AS customer_count,
                COALESCE(cohort_ltv_vnd, 0)::bigint AS cohort_ltv_vnd
            FROM public.mv_customer_cohort_monthly
            WHERE ($1::date IS NULL OR cohort_month >= date_trunc('month', $1::date)::date)
              AND ($2::date IS NULL OR cohort_month <= date_trunc('month', $2::date)::date)
            ORDER BY cohort_month ASC
            """,
            start_date,
            end_date,
        )

    async def fetch_funnel_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COALESCE(SUM(page_views), 0)::bigint AS page_views,
                COALESCE(SUM(product_views), 0)::bigint AS product_views,
                COALESCE(SUM(add_to_carts), 0)::bigint AS add_to_carts,
                COALESCE(SUM(begin_checkouts), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchases), 0)::bigint AS purchases
            FROM public.mv_conversion_funnel_daily
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR utm_source = $3::text)
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_funnel_utm_breakdown(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                COALESCE(utm_source, 'direct') AS utm_source,
                COALESCE(SUM(page_views), 0)::bigint AS page_views,
                COALESCE(SUM(product_views), 0)::bigint AS product_views,
                COALESCE(SUM(add_to_carts), 0)::bigint AS add_to_carts,
                COALESCE(SUM(begin_checkouts), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchases), 0)::bigint AS purchases
            FROM public.mv_conversion_funnel_daily
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR utm_source = $3::text)
            GROUP BY COALESCE(utm_source, 'direct')
            ORDER BY purchases DESC, page_views DESC, utm_source ASC
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_daily_funnel(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                event_date,
                COALESCE(SUM(page_views), 0)::bigint AS page_views,
                COALESCE(SUM(product_views), 0)::bigint AS product_views,
                COALESCE(SUM(add_to_carts), 0)::bigint AS add_to_carts,
                COALESCE(SUM(begin_checkouts), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchases), 0)::bigint AS purchases
            FROM public.mv_conversion_funnel_daily
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR utm_source = $3::text)
            GROUP BY event_date
            ORDER BY event_date ASC
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_daily_funnel_agg_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COALESCE(SUM(views_cnt), 0)::bigint AS page_views,
                COALESCE(SUM(views_cnt), 0)::bigint AS product_views,
                COALESCE(SUM(atc_cnt), 0)::bigint AS add_to_carts,
                COALESCE(SUM(checkout_cnt), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchase_cnt), 0)::bigint AS purchases
            FROM public.daily_funnel_agg
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR source_surface = $3::text)
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_daily_funnel_agg_utm_breakdown(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                COALESCE(source_surface, 'storefront') AS utm_source,
                COALESCE(SUM(views_cnt), 0)::bigint AS page_views,
                COALESCE(SUM(views_cnt), 0)::bigint AS product_views,
                COALESCE(SUM(atc_cnt), 0)::bigint AS add_to_carts,
                COALESCE(SUM(checkout_cnt), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchase_cnt), 0)::bigint AS purchases
            FROM public.daily_funnel_agg
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR source_surface = $3::text)
            GROUP BY COALESCE(source_surface, 'storefront')
            ORDER BY purchases DESC, page_views DESC, utm_source ASC
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_daily_funnel_agg_series(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        utm_source: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                event_date,
                COALESCE(SUM(views_cnt), 0)::bigint AS page_views,
                COALESCE(SUM(views_cnt), 0)::bigint AS product_views,
                COALESCE(SUM(atc_cnt), 0)::bigint AS add_to_carts,
                COALESCE(SUM(checkout_cnt), 0)::bigint AS begin_checkouts,
                COALESCE(SUM(purchase_cnt), 0)::bigint AS purchases
            FROM public.daily_funnel_agg
            WHERE ($1::date IS NULL OR event_date >= $1::date)
              AND ($2::date IS NULL OR event_date <= $2::date)
              AND ($3::text IS NULL OR source_surface = $3::text)
            GROUP BY event_date
            ORDER BY event_date ASC
            """,
            start_date,
            end_date,
            utm_source,
        )

    async def fetch_affiliate_partners(
        self,
        *,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                ap.id,
                ap.code,
                ap.display_name,
                ap.commission_rate_bps,
                ap.status,
                COUNT(aa.id)::bigint AS orders_count,
                COALESCE(SUM(aa.order_net_vnd), 0)::bigint AS revenue_vnd,
                COALESCE(SUM(aa.commission_vnd), 0)::bigint AS commission_vnd
            FROM public.affiliate_partners ap
            LEFT JOIN public.affiliate_attributions aa
                ON aa.partner_id = ap.id
               AND UPPER(aa.status) != 'VOIDED'
               AND (
                   $1::date IS NULL
                   OR (aa.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
               )
               AND (
                   $2::date IS NULL
                   OR (aa.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
               )
            GROUP BY ap.id, ap.code, ap.display_name, ap.commission_rate_bps, ap.status
            ORDER BY revenue_vnd DESC, orders_count DESC, ap.commission_rate_bps DESC, ap.code ASC
            """,
            start_date,
            end_date,
        )

    async def fetch_warehouse_health(
        self,
        *,
        warehouse_code: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                h.warehouse_id,
                h.warehouse_code,
                w.name AS warehouse_name,
                COALESCE(w.is_hub, FALSE) AS is_hub,
                COALESCE(h.total_skus, 0)::bigint AS total_skus,
                COALESCE(h.stockout_skus, 0)::bigint AS stockout_skus,
                COALESCE(h.low_stock_skus, 0)::bigint AS low_stock_skus,
                COALESCE(h.inventory_value_vnd, 0)::bigint AS inventory_value_vnd,
                w.latitude,
                w.longitude,
                w.address
            FROM public.mv_inventory_health_daily h
            INNER JOIN public.warehouses w ON w.id = h.warehouse_id
            WHERE ($1::text IS NULL OR h.warehouse_code = $1::text)
            ORDER BY h.warehouse_code ASC
            """,
            warehouse_code,
        )

    async def fetch_cross_filtered_overview_totals(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
        warehouse_code: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            WITH filtered_orders AS (
                SELECT
                    o.id,
                    o.subtotal_vnd,
                    o.discount_amount,
                    o.total_vnd,
                    o.platform_fee_vnd,
                    o.platform_tax_withheld_vnd
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND ($3::text IS NULL OR o.channel = $3::text)
                  AND ($4::text IS NULL OR w.code = $4::text)
            ),
            oi_agg AS (
                SELECT
                    oi.order_id,
                    COALESCE(SUM(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
                FROM public.order_items oi
                INNER JOIN filtered_orders fo ON fo.id = oi.order_id
                GROUP BY oi.order_id
            ),
            re_agg AS (
                SELECT
                    re.order_id,
                    COALESCE(SUM(re.refund_vnd), 0)::bigint AS refund_vnd
                FROM public.returns_exchanges re
                INNER JOIN filtered_orders fo ON fo.id = re.order_id
                WHERE re.status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
                GROUP BY re.order_id
            )
            SELECT
                COUNT(*)::bigint AS order_count,
                COALESCE(SUM(fo.subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                COALESCE(SUM(fo.discount_amount), 0)::bigint AS discount_total_vnd,
                COALESCE(SUM(COALESCE(re.refund_vnd, 0)), 0)::bigint AS refund_total_vnd,
                COALESCE(
                    SUM(GREATEST(0, fo.total_vnd - COALESCE(re.refund_vnd, 0))),
                    0
                )::bigint AS gross_revenue_vnd,
                COALESCE(
                    SUM(
                        GREATEST(
                            0,
                            fo.subtotal_vnd - fo.discount_amount - COALESCE(re.refund_vnd, 0)
                        )
                    ),
                    0
                )::bigint AS net_revenue_vnd,
                COALESCE(SUM(COALESCE(oi.cogs_vnd, 0)), 0)::bigint AS cogs_vnd,
                COALESCE(SUM(fo.platform_fee_vnd), 0)::bigint AS fee_vnd,
                COALESCE(SUM(fo.platform_tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd
            FROM filtered_orders fo
            LEFT JOIN oi_agg oi ON oi.order_id = fo.id
            LEFT JOIN re_agg re ON re.order_id = fo.id
            """,
            start_date,
            end_date,
            channel,
            warehouse_code,
        )

    async def fetch_cross_filtered_daily_series(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
        warehouse_code: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH filtered_orders AS (
                SELECT
                    o.id,
                    (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS revenue_date,
                    o.subtotal_vnd,
                    o.discount_amount,
                    o.total_vnd
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND ($3::text IS NULL OR o.channel = $3::text)
                  AND ($4::text IS NULL OR w.code = $4::text)
            ),
            re_agg AS (
                SELECT
                    re.order_id,
                    COALESCE(SUM(re.refund_vnd), 0)::bigint AS refund_vnd
                FROM public.returns_exchanges re
                INNER JOIN filtered_orders fo ON fo.id = re.order_id
                WHERE re.status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
                GROUP BY re.order_id
            )
            SELECT
                fo.revenue_date,
                COUNT(*)::bigint AS order_count,
                COALESCE(SUM(fo.subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                COALESCE(SUM(fo.discount_amount), 0)::bigint AS discount_total_vnd,
                COALESCE(
                    SUM(GREATEST(0, fo.total_vnd - COALESCE(re.refund_vnd, 0))),
                    0
                )::bigint AS gross_revenue_vnd
            FROM filtered_orders fo
            LEFT JOIN re_agg re ON re.order_id = fo.id
            GROUP BY fo.revenue_date
            ORDER BY fo.revenue_date ASC
            """,
            start_date,
            end_date,
            channel,
            warehouse_code,
        )

    async def fetch_channel_breakdown_by_warehouse(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        warehouse_code: str,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH all_channels(channel) AS (
                VALUES ('WEB'), ('SHOPEE'), ('POS'), ('TIKTOK')
            ),
            filtered_orders AS (
                SELECT
                    o.id,
                    o.channel,
                    o.subtotal_vnd,
                    o.discount_amount,
                    o.total_vnd,
                    o.platform_fee_vnd,
                    o.platform_tax_withheld_vnd
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND w.code = $3::text
            ),
            re_agg AS (
                SELECT
                    re.order_id,
                    COALESCE(SUM(re.refund_vnd), 0)::bigint AS refund_vnd
                FROM public.returns_exchanges re
                INNER JOIN filtered_orders fo ON fo.id = re.order_id
                WHERE re.status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
                GROUP BY re.order_id
            ),
            filtered AS (
                SELECT
                    fo.channel,
                    COUNT(*)::bigint AS order_count,
                    COALESCE(SUM(fo.subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
                    COALESCE(SUM(fo.discount_amount), 0)::bigint AS discount_total_vnd,
                    COALESCE(
                        SUM(GREATEST(0, fo.total_vnd - COALESCE(re.refund_vnd, 0))),
                        0
                    )::bigint AS gross_revenue_vnd,
                    COALESCE(SUM(fo.platform_fee_vnd), 0)::bigint AS fee_vnd,
                    COALESCE(SUM(fo.platform_tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd
                FROM filtered_orders fo
                LEFT JOIN re_agg re ON re.order_id = fo.id
                GROUP BY fo.channel
            )
            SELECT
                c.channel,
                COALESCE(f.order_count, 0)::bigint AS order_count,
                COALESCE(f.gross_subtotal_vnd, 0)::bigint AS gross_subtotal_vnd,
                COALESCE(f.discount_total_vnd, 0)::bigint AS discount_total_vnd,
                COALESCE(f.gross_revenue_vnd, 0)::bigint AS gross_revenue_vnd,
                COALESCE(f.fee_vnd, 0)::bigint AS fee_vnd,
                COALESCE(f.tax_withheld_vnd, 0)::bigint AS tax_withheld_vnd,
                GREATEST(
                    0,
                    COALESCE(f.gross_revenue_vnd, 0)
                    - COALESCE(f.fee_vnd, 0)
                    - COALESCE(f.tax_withheld_vnd, 0)
                )::bigint AS net_payout_vnd
            FROM all_channels c
            LEFT JOIN filtered f ON f.channel = c.channel
            ORDER BY gross_revenue_vnd DESC, c.channel ASC
            """,
            start_date,
            end_date,
            warehouse_code,
        )

    async def fetch_branch_breakdown_by_channel(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH filtered_orders AS (
                SELECT
                    o.id,
                    o.warehouse_id,
                    o.subtotal_vnd,
                    o.discount_amount
                FROM public.orders o
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND o.channel = $3::text
            ),
            oi_agg AS (
                SELECT
                    oi.order_id,
                    COALESCE(SUM(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
                FROM public.order_items oi
                INNER JOIN filtered_orders fo ON fo.id = oi.order_id
                GROUP BY oi.order_id
            ),
            re_agg AS (
                SELECT
                    re.order_id,
                    COALESCE(SUM(re.refund_vnd), 0)::bigint AS refund_vnd
                FROM public.returns_exchanges re
                INNER JOIN filtered_orders fo ON fo.id = re.order_id
                WHERE re.status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
                GROUP BY re.order_id
            ),
            by_wh AS (
                SELECT
                    fo.warehouse_id,
                    COALESCE(
                        SUM(
                            GREATEST(
                                0,
                                fo.subtotal_vnd - fo.discount_amount - COALESCE(re.refund_vnd, 0)
                            )
                        ),
                        0
                    )::bigint AS net_revenue_vnd,
                    COALESCE(SUM(COALESCE(oi.cogs_vnd, 0)), 0)::bigint AS cogs_vnd
                FROM filtered_orders fo
                LEFT JOIN oi_agg oi ON oi.order_id = fo.id
                LEFT JOIN re_agg re ON re.order_id = fo.id
                GROUP BY fo.warehouse_id
            )
            SELECT
                w.id AS warehouse_id,
                w.code AS warehouse_code,
                w.name AS warehouse_name,
                COALESCE(w.is_hub, FALSE) AS is_hub,
                COALESCE(bw.net_revenue_vnd, 0)::bigint AS net_revenue_vnd,
                COALESCE(bw.cogs_vnd, 0)::bigint AS cogs_vnd
            FROM public.warehouses w
            LEFT JOIN by_wh bw ON bw.warehouse_id = w.id
            WHERE w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
            ORDER BY net_revenue_vnd DESC, w.code ASC
            """,
            start_date,
            end_date,
            channel,
        )

    async def fetch_top_sku_velocity(
        self,
        *,
        warehouse_code: str | None,
        limit: int,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                v.variant_id,
                pv.product_id,
                pv.sku,
                p.name AS product_name,
                p.slug AS product_slug,
                pv.size,
                pv.color,
                v.warehouse_id,
                w.code AS warehouse_code,
                w.name AS warehouse_name,
                COALESCE(v.units_sold_7d, 0)::bigint AS units_sold_7d,
                COALESCE(v.net_sales_7d_vnd, 0)::bigint AS net_sales_7d_vnd,
                COALESCE(ib.available, 0)::bigint AS available_qty
            FROM public.mv_sku_velocity_7d v
            INNER JOIN public.product_variants pv ON pv.id = v.variant_id
            INNER JOIN public.products p ON p.id = pv.product_id
            INNER JOIN public.warehouses w ON w.id = v.warehouse_id
            LEFT JOIN public.inventory_balances ib
                ON ib.variant_id = v.variant_id AND ib.warehouse_id = v.warehouse_id
            WHERE ($1::text IS NULL OR w.code = $1::text)
            ORDER BY
                GREATEST(
                    0,
                    ROUND(COALESCE(v.units_sold_7d, 0) * 4.0 * 1.3)::bigint
                    - COALESCE(ib.available, 0)
                ) DESC,
                (
                    COALESCE(ib.available, 0)::float8
                    / GREATEST(COALESCE(v.units_sold_7d, 0)::float8 / 7.0, 0.01)
                ) ASC,
                v.units_sold_7d DESC,
                pv.sku ASC
            LIMIT $2::int
            """,
            warehouse_code,
            limit,
        )

    async def fetch_alert_counts(self) -> tuple[int, dict[str, int]]:
        open_count = await self._conn.fetchval(
            """
            SELECT COUNT(*)::bigint
            FROM public.anomaly_alerts
            WHERE LOWER(status) = 'open'
            """
        )
        rows = await self._conn.fetch(
            """
            SELECT
                UPPER(severity) AS severity,
                COUNT(*)::bigint AS count
            FROM public.anomaly_alerts
            GROUP BY UPPER(severity)
            ORDER BY severity ASC
            """
        )
        severity_counts = {str(r["severity"]): int(r["count"]) for r in rows}
        return int(open_count or 0), severity_counts

    async def fetch_recent_alerts(self, *, limit: int) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                a.id,
                RIGHT(a.id::text, 8) AS short_id,
                a.entity_type,
                a.entity_id,
                o.order_code,
                o.total_vnd AS order_total_vnd,
                o.channel AS order_channel,
                a.warehouse_id,
                w.code AS warehouse_code,
                w.name AS warehouse_name,
                a.anomaly_type,
                a.severity,
                a.score,
                a.status,
                a.model_version,
                a.scored_at,
                a.explanation_json
            FROM public.anomaly_alerts a
            LEFT JOIN public.warehouses w ON w.id = a.warehouse_id
            LEFT JOIN public.orders o ON o.id = a.entity_id
            ORDER BY
                CASE UPPER(a.severity)
                    WHEN 'CRITICAL' THEN 4
                    WHEN 'HIGH' THEN 3
                    WHEN 'MEDIUM' THEN 2
                    ELSE 1
                END DESC,
                a.score DESC,
                a.scored_at DESC,
                a.id DESC
            LIMIT $1::int
            """,
            limit,
        )

    async def fetch_voc_coverage(self) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                (SELECT COUNT(*)::bigint FROM public.review_absa_predictions) AS analyzed_reviews,
                (SELECT COUNT(*)::bigint FROM public.product_reviews) AS total_reviews,
                (SELECT COUNT(*)::bigint FROM public.product_aspect_qc_summary) AS total_qc_rows,
                (
                    SELECT COUNT(*)::bigint
                    FROM public.product_aspect_qc_summary
                    WHERE UPPER(qc_alert_level) != 'OK'
                ) AS flagged_qc_rows
            """
        )

    async def fetch_voc_aspect_scorecard(self) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                aspect_key,
                COALESCE(SUM(n_active), 0)::bigint AS n_active,
                COALESCE(SUM(n_pos), 0)::bigint AS n_pos,
                COALESCE(SUM(n_neu), 0)::bigint AS n_neu,
                COALESCE(SUM(n_neg), 0)::bigint AS n_neg,
                COUNT(*) FILTER (
                    WHERE UPPER(qc_alert_level) != 'OK'
                )::bigint AS flagged_products_count
            FROM public.product_aspect_qc_summary
            GROUP BY aspect_key
            ORDER BY COALESCE(SUM(n_neg), 0) DESC, aspect_key ASC
            """
        )

    async def fetch_voc_qc_alerts(self, *, limit: int) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            SELECT
                q.product_id,
                p.spu_code,
                p.name AS product_name,
                q.aspect_key,
                q.n_active::bigint AS n_active,
                q.n_neg::bigint AS n_neg,
                q.eb_neg_rate::float8 AS eb_neg_rate,
                q.qc_alert_level,
                COALESCE(
                    (
                        SELECT ARRAY_AGG(sub.comment)
                        FROM (
                            SELECT pr.comment
                            FROM public.product_reviews pr
                            LEFT JOIN public.review_absa_predictions rap
                                ON rap.review_id = pr.id
                            WHERE pr.product_id = q.product_id
                              AND pr.comment IS NOT NULL
                              AND LENGTH(TRIM(pr.comment)) > 0
                              AND (
                                  CASE q.aspect_key
                                      WHEN 'chat_lieu' THEN rap.chat_lieu_cls = 1
                                      WHEN 'kieu_dang' THEN rap.kieu_dang_cls = 1
                                      WHEN 'kich_co' THEN rap.kich_co_cls = 1
                                      WHEN 'gia_ca' THEN rap.gia_ca_cls = 1
                                      WHEN 'dich_vu' THEN rap.dich_vu_cls = 1
                                      ELSE FALSE
                                  END
                                  OR pr.rating <= 3
                              )
                            ORDER BY
                                CASE
                                    WHEN (
                                        CASE q.aspect_key
                                            WHEN 'chat_lieu' THEN rap.chat_lieu_cls = 1
                                            WHEN 'kieu_dang' THEN rap.kieu_dang_cls = 1
                                            WHEN 'kich_co' THEN rap.kich_co_cls = 1
                                            WHEN 'gia_ca' THEN rap.gia_ca_cls = 1
                                            WHEN 'dich_vu' THEN rap.dich_vu_cls = 1
                                            ELSE FALSE
                                        END
                                    ) THEN 0
                                    ELSE 1
                                END ASC,
                                pr.rating ASC,
                                pr.created_at DESC
                            LIMIT 2
                        ) sub
                    ),
                    ARRAY[]::text[]
                ) AS sample_comments
            FROM public.product_aspect_qc_summary q
            INNER JOIN public.products p ON p.id = q.product_id
            WHERE q.n_neg > 0 OR UPPER(q.qc_alert_level) != 'OK'
            ORDER BY
                CASE UPPER(q.qc_alert_level)
                    WHEN 'HIGH' THEN 3
                    WHEN 'MEDIUM' THEN 2
                    ELSE 1
                END DESC,
                q.eb_neg_rate DESC,
                q.n_neg DESC,
                p.name ASC
            LIMIT $1::int
            """,
            limit,
        )

    async def fetch_order_health_counts(self) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COUNT(*)::bigint AS total_orders,
                COUNT(*) FILTER (
                    WHERE LOWER(status) IN ('cancelled', 'canceled')
                )::bigint AS cancelled_orders,
                COUNT(*) FILTER (
                    WHERE LOWER(status) IN ('returned', 'refunded')
                )::bigint AS returned_orders
            FROM public.orders
            """
        )

    async def fetch_payment_health_counts(self) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            SELECT
                COUNT(*)::bigint AS total_attempts,
                COUNT(*) FILTER (
                    WHERE LOWER(status) IN ('failed', 'error', 'declined', 'expired')
                )::bigint AS failed_attempts
            FROM public.payment_attempts
            """
        )

    async def fetch_audit_chain_status(self) -> tuple[int, bool]:
        row = await self._conn.fetchrow(
            """
            WITH ordered AS (
                SELECT
                    id,
                    prev_hash,
                    event_hash,
                    LAG(event_hash) OVER (ORDER BY created_at ASC, id ASC) AS expected_prev_hash
                FROM public.audit_events
            )
            SELECT
                COUNT(*)::bigint AS total_events,
                COALESCE(
                    BOOL_AND(
                        event_hash IS NOT NULL
                        AND (expected_prev_hash IS NULL OR prev_hash = expected_prev_hash)
                    ),
                    TRUE
                ) AS chain_intact
            FROM ordered
            """
        )
        if row is None:
            return 0, True
        return int(row["total_events"] or 0), bool(row["chain_intact"])


    async def fetch_channel_pnl_enrichment(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
        warehouse_code: str | None,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH scoped_orders AS (
                SELECT
                    o.id,
                    o.channel,
                    o.status
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                WHERE (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND ($3::text IS NULL OR o.channel = $3::text)
                  AND ($4::text IS NULL OR w.code = $4::text)
            ),
            oi_agg AS (
                SELECT
                    oi.order_id,
                    COALESCE(SUM(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
                FROM public.order_items oi
                INNER JOIN scoped_orders so ON so.id = oi.order_id
                WHERE so.status NOT IN ('CANCELLED', 'RETURNED')
                GROUP BY oi.order_id
            ),
            re_agg AS (
                SELECT
                    re.order_id,
                    COALESCE(SUM(re.refund_vnd), 0)::bigint AS refund_vnd,
                    BOOL_OR(COALESCE(re.is_defective, FALSE)) AS has_defective,
                    COUNT(*)::bigint AS return_events
                FROM public.returns_exchanges re
                INNER JOIN scoped_orders so ON so.id = re.order_id
                WHERE re.status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
                GROUP BY re.order_id
            )
            SELECT
                so.channel,
                COUNT(*)::bigint AS total_orders,
                COUNT(*) FILTER (WHERE UPPER(so.status) IN ('CANCELLED', 'CANCELED'))::bigint
                    AS cancelled_orders,
                COUNT(*) FILTER (
                    WHERE UPPER(so.status) IN ('RETURNED', 'REFUNDED')
                       OR COALESCE(re.return_events, 0) > 0
                )::bigint AS returned_orders,
                COUNT(*) FILTER (
                    WHERE COALESCE(re.return_events, 0) > 0
                      AND COALESCE(re.has_defective, FALSE)
                )::bigint AS defective_returns,
                COUNT(*) FILTER (
                    WHERE COALESCE(re.return_events, 0) > 0
                      AND NOT COALESCE(re.has_defective, FALSE)
                )::bigint AS non_defective_returns,
                COALESCE(SUM(COALESCE(re.refund_vnd, 0)), 0)::bigint AS refund_vnd,
                COALESCE(SUM(COALESCE(oi.cogs_vnd, 0)), 0)::bigint AS cogs_vnd
            FROM scoped_orders so
            LEFT JOIN oi_agg oi ON oi.order_id = so.id
            LEFT JOIN re_agg re ON re.order_id = so.id
            GROUP BY so.channel
            ORDER BY total_orders DESC, so.channel ASC
            """,
            start_date,
            end_date,
            channel,
            warehouse_code,
        )

    async def fetch_top_products(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
        warehouse_code: str | None,
        limit: int = 10,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH scoped_orders AS (
                SELECT o.id
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND ($3::text IS NULL OR o.channel = $3::text)
                  AND ($4::text IS NULL OR w.code = $4::text)
            ),
            prod_sales AS (
                SELECT
                    pv.product_id,
                    COALESCE(SUM(oi.qty), 0)::bigint AS units_sold,
                    COALESCE(
                        SUM(
                            GREATEST(
                                0,
                                (oi.qty * oi.unit_price)
                                - COALESCE(oi.voucher_discount_allocated, 0)
                            )
                        ),
                        0
                    )::bigint AS net_revenue_vnd,
                    COALESCE(SUM(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
                FROM public.order_items oi
                INNER JOIN scoped_orders so ON so.id = oi.order_id
                INNER JOIN public.product_variants pv ON pv.id = oi.variant_id
                GROUP BY pv.product_id
            ),
            size_health AS (
                SELECT
                    pv.product_id,
                    COUNT(DISTINCT pv.size)::bigint AS total_sizes,
                    COUNT(DISTINCT pv.size) FILTER (
                        WHERE COALESCE(ib.available, 0) <= 5
                    )::bigint AS low_or_oos_sizes,
                    COALESCE(SUM(ib.available), 0)::bigint AS available_total
                FROM public.product_variants pv
                INNER JOIN public.inventory_balances ib ON ib.variant_id = pv.id
                INNER JOIN public.warehouses w ON w.id = ib.warehouse_id
                WHERE pv.is_active
                  AND w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
                  AND ($4::text IS NULL OR w.code = $4::text)
                GROUP BY pv.product_id
            )
            SELECT
                p.id AS product_id,
                p.spu_code,
                p.name AS product_name,
                c.name AS category_name,
                ps.units_sold,
                ps.net_revenue_vnd,
                ps.cogs_vnd,
                COALESCE(sh.total_sizes, 0)::bigint AS total_sizes,
                COALESCE(sh.low_or_oos_sizes, 0)::bigint AS low_or_oos_sizes,
                COALESCE(sh.available_total, 0)::bigint AS available_total
            FROM prod_sales ps
            INNER JOIN public.products p ON p.id = ps.product_id
            LEFT JOIN public.categories c ON c.id = p.category_id
            LEFT JOIN size_health sh ON sh.product_id = p.id
            ORDER BY ps.net_revenue_vnd DESC, ps.units_sold DESC, p.name ASC
            LIMIT $5::int
            """,
            start_date,
            end_date,
            channel,
            warehouse_code,
            limit,
        )

    async def fetch_customer_mix(
        self,
        *,
        start_date: date | None,
        end_date: date | None,
        channel: str | None,
        warehouse_code: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            WITH first_order AS (
                SELECT
                    user_id,
                    MIN((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS first_date
                FROM public.orders
                WHERE status NOT IN ('CANCELLED', 'RETURNED')
                  AND user_id IS NOT NULL
                GROUP BY user_id
            ),
            scoped AS (
                SELECT
                    o.user_id,
                    o.total_vnd,
                    CASE
                        WHEN o.user_id IS NULL THEN 'GUEST'
                        WHEN (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = fo.first_date
                            THEN 'NEW'
                        ELSE 'RETURNING'
                    END AS seg
                FROM public.orders o
                INNER JOIN public.warehouses w ON w.id = o.warehouse_id
                LEFT JOIN first_order fo ON fo.user_id = o.user_id
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (
                      $1::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date
                  )
                  AND (
                      $2::date IS NULL
                      OR (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date
                  )
                  AND ($3::text IS NULL OR o.channel = $3::text)
                  AND ($4::text IS NULL OR w.code = $4::text)
            )
            SELECT
                COUNT(*) FILTER (WHERE seg = 'NEW')::bigint AS new_orders,
                COUNT(*) FILTER (WHERE seg = 'RETURNING')::bigint AS returning_orders,
                COUNT(*) FILTER (WHERE seg = 'GUEST')::bigint AS guest_orders,
                COUNT(DISTINCT user_id) FILTER (WHERE seg = 'NEW')::bigint AS new_customers,
                COUNT(DISTINCT user_id) FILTER (WHERE seg = 'RETURNING')::bigint
                    AS returning_customers,
                COALESCE(SUM(total_vnd) FILTER (WHERE seg = 'NEW'), 0)::bigint AS new_revenue_vnd,
                COALESCE(SUM(total_vnd) FILTER (WHERE seg = 'RETURNING'), 0)::bigint
                    AS returning_revenue_vnd,
                COALESCE(SUM(total_vnd) FILTER (WHERE seg = 'GUEST'), 0)::bigint
                    AS guest_revenue_vnd
            FROM scoped
            """,
            start_date,
            end_date,
            channel,
            warehouse_code,
        )

    async def fetch_broken_size_runs(
        self,
        *,
        warehouse_code: str | None,
        limit: int = 12,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH spu_color_wh AS (
                SELECT
                    p.id AS product_id,
                    p.spu_code,
                    p.name AS product_name,
                    COALESCE(pv.color, 'Mặc định') AS color,
                    w.code AS warehouse_code,
                    COALESCE(w.is_hub, FALSE) AS is_hub,
                    COALESCE(pv.size, 'FS') AS size,
                    COALESCE(SUM(ib.available), 0)::bigint AS avail
                FROM public.products p
                INNER JOIN public.product_variants pv ON pv.product_id = p.id AND pv.is_active
                INNER JOIN public.inventory_balances ib ON ib.variant_id = pv.id
                INNER JOIN public.warehouses w ON w.id = ib.warehouse_id
                WHERE p.is_active
                  AND w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
                  AND ($1::text IS NULL OR w.code = $1::text)
                GROUP BY p.id, p.spu_code, p.name, COALESCE(pv.color, 'Mặc định'),
                         w.code, w.is_hub, COALESCE(pv.size, 'FS')
            ),
            grouped AS (
                SELECT
                    product_id,
                    spu_code,
                    product_name,
                    color,
                    warehouse_code,
                    is_hub,
                    COUNT(*)::bigint AS total_sizes,
                    COUNT(*) FILTER (WHERE avail <= 10)::bigint AS low_or_oos_sizes,
                    COALESCE(SUM(avail), 0)::bigint AS total_available,
                    COALESCE(MIN(avail), 0)::bigint AS min_size_available,
                    COALESCE(MAX(avail), 0)::bigint AS max_size_available,
                    ARRAY_AGG(
                        size || ':' || avail::text
                        ORDER BY
                            CASE UPPER(size)
                                WHEN 'XS' THEN 1
                                WHEN 'S' THEN 2
                                WHEN 'M' THEN 3
                                WHEN 'L' THEN 4
                                WHEN 'XL' THEN 5
                                WHEN 'XXL' THEN 6
                                ELSE 9
                            END,
                            size
                    ) AS size_pairs
                FROM spu_color_wh
                GROUP BY product_id, spu_code, product_name, color, warehouse_code, is_hub
                HAVING COUNT(*) >= 2
                   AND (
                       MIN(avail) <= 5
                       OR (MIN(avail) <= 10 AND MAX(avail) >= 18)
                   )
            )
            SELECT
                product_id,
                spu_code,
                product_name,
                color,
                warehouse_code,
                is_hub,
                total_sizes,
                low_or_oos_sizes,
                total_available,
                min_size_available,
                size_pairs
            FROM grouped
            ORDER BY min_size_available ASC, (max_size_available - min_size_available) DESC,
                     product_name ASC
            LIMIT $2::int
            """,
            warehouse_code,
            limit,
        )

    async def fetch_dead_stock_summary(
        self,
        *,
        warehouse_code: str | None,
    ) -> asyncpg.Record | None:
        return await self._conn.fetchrow(
            """
            WITH max_dt AS (
                SELECT COALESCE(
                    MAX((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date),
                    CURRENT_DATE
                ) AS anchor_date
                FROM public.orders
            ),
            sales_30d AS (
                SELECT
                    oi.variant_id,
                    o.warehouse_id,
                    COALESCE(SUM(oi.qty), 0)::bigint AS qty_30d
                FROM public.order_items oi
                INNER JOIN public.orders o ON o.id = oi.order_id
                CROSS JOIN max_dt
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                      >= (max_dt.anchor_date - INTERVAL '29 days')::date
                GROUP BY oi.variant_id, o.warehouse_id
            )
            SELECT
                COUNT(*)::bigint AS total_dead_skus,
                COALESCE(SUM(ib.available), 0)::bigint AS total_dead_units,
                COALESCE(SUM(ib.available * pv.unit_cost), 0)::bigint AS tied_capital_vnd
            FROM public.inventory_balances ib
            INNER JOIN public.product_variants pv ON pv.id = ib.variant_id
            INNER JOIN public.warehouses w ON w.id = ib.warehouse_id
            LEFT JOIN sales_30d s
                ON s.variant_id = ib.variant_id AND s.warehouse_id = ib.warehouse_id
            WHERE w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
              AND ($1::text IS NULL OR w.code = $1::text)
              AND ib.available > 0
              AND COALESCE(s.qty_30d, 0) = 0
            """,
            warehouse_code,
        )

    async def fetch_dead_stock_items(
        self,
        *,
        warehouse_code: str | None,
        limit: int = 12,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH max_dt AS (
                SELECT COALESCE(
                    MAX((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date),
                    CURRENT_DATE
                ) AS anchor_date
                FROM public.orders
            ),
            sales_30d AS (
                SELECT
                    oi.variant_id,
                    o.warehouse_id,
                    COALESCE(SUM(oi.qty), 0)::bigint AS qty_30d
                FROM public.order_items oi
                INNER JOIN public.orders o ON o.id = oi.order_id
                CROSS JOIN max_dt
                WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
                  AND (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                      >= (max_dt.anchor_date - INTERVAL '29 days')::date
                GROUP BY oi.variant_id, o.warehouse_id
            )
            SELECT
                ib.variant_id,
                pv.sku,
                p.name AS product_name,
                pv.size,
                pv.color,
                w.code AS warehouse_code,
                ib.available::bigint AS available_qty,
                pv.unit_cost::bigint AS unit_cost_vnd,
                (ib.available * pv.unit_cost)::bigint AS tied_capital_vnd,
                0::bigint AS units_sold_30d
            FROM public.inventory_balances ib
            INNER JOIN public.product_variants pv ON pv.id = ib.variant_id
            INNER JOIN public.products p ON p.id = pv.product_id
            INNER JOIN public.warehouses w ON w.id = ib.warehouse_id
            LEFT JOIN sales_30d s
                ON s.variant_id = ib.variant_id AND s.warehouse_id = ib.warehouse_id
            WHERE w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
              AND ($1::text IS NULL OR w.code = $1::text)
              AND ib.available > 0
              AND COALESCE(s.qty_30d, 0) = 0
            ORDER BY (ib.available * pv.unit_cost) DESC, ib.available DESC, pv.sku ASC
            LIMIT $2::int
            """,
            warehouse_code,
            limit,
        )

    async def fetch_transfer_opportunities(
        self,
        *,
        warehouse_code: str | None,
        limit: int = 12,
    ) -> list[asyncpg.Record]:
        return await self._conn.fetch(
            """
            WITH v_stock AS (
                SELECT
                    ib.variant_id,
                    pv.sku,
                    p.name AS product_name,
                    pv.size,
                    pv.color,
                    w.code AS warehouse_code,
                    ib.available::bigint AS available
                FROM public.inventory_balances ib
                INNER JOIN public.product_variants pv ON pv.id = ib.variant_id AND pv.is_active
                INNER JOIN public.products p ON p.id = pv.product_id AND p.is_active
                INNER JOIN public.warehouses w ON w.id = ib.warehouse_id
                WHERE w.code IN ('HUB-HCM', 'HCM-Q1', 'HCM-TD', 'HN-CG')
            ),
            ranked AS (
                SELECT
                    d.variant_id,
                    d.sku,
                    d.product_name,
                    d.size,
                    d.color,
                    d.warehouse_code AS donor_warehouse_code,
                    d.available AS donor_available,
                    r.warehouse_code AS receiver_warehouse_code,
                    r.available AS receiver_available,
                    GREATEST(
                        1,
                        LEAST(
                            (d.available - 10),
                            (10 - r.available)
                        )
                    )::bigint AS suggested_transfer_qty,
                    ROW_NUMBER() OVER (
                        PARTITION BY d.variant_id, r.warehouse_code
                        ORDER BY d.available DESC
                    ) AS rn
                FROM v_stock d
                INNER JOIN v_stock r
                    ON r.variant_id = d.variant_id
                   AND r.warehouse_code != d.warehouse_code
                WHERE d.available >= 12
                  AND r.available <= 4
                  AND (
                      $1::text IS NULL
                      OR d.warehouse_code = $1::text
                      OR r.warehouse_code = $1::text
                  )
            )
            SELECT
                variant_id,
                sku,
                product_name,
                size,
                color,
                donor_warehouse_code,
                donor_available,
                receiver_warehouse_code,
                receiver_available,
                suggested_transfer_qty
            FROM ranked
            WHERE rn = 1
            ORDER BY receiver_available ASC, (donor_available - receiver_available) DESC, sku ASC
            LIMIT $2::int
            """,
            warehouse_code,
            limit,
        )
