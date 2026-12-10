-- KOMA STUDIO — Post-Data Migration 003 (6 BI Materialized Views + Unique Indexes)
-- DO NOT RUN in Phase 0 Pre-Data! Run ONLY after 002b_triggers_and_indexes.sql.
-- Every MV includes a non-partial UNIQUE INDEX to support REFRESH MATERIALIZED VIEW CONCURRENTLY.

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_daily_revenue AS
SELECT
    date_trunc('day', created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS revenue_date,
    channel,
    count(*)::bigint AS order_count,
    coalesce(sum(grand_total_vnd), 0)::bigint AS gross_revenue_vnd
FROM public.orders
WHERE status NOT IN ('CANCELLED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_daily_revenue
    ON public.mv_daily_revenue (revenue_date, channel);

-- Remaining 5 MVs (mv_sku_velocity, mv_warehouse_stock_health, mv_channel_margin,
-- mv_customer_rfm, mv_ai_conversion_funnel) will be finalized in Phase 2 BI after Data Invariants pass.
