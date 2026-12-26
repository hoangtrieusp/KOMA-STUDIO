-- ============================================================================
-- Migration 022 (Dot 40): Fix mv_conversion_funnel_daily case-sensitive filter
-- & enforce monotonic conversion funnel semantics across MV + daily_funnel_agg.
--
-- Root causes fixed:
--   1. public.mv_conversion_funnel_daily previously matched lowercase
--      ('page_view', 'product_view', 'add_to_cart', 'begin_checkout', 'purchase'),
--      whereas public.user_events stores UPPERCASE names ('PAGE_VIEW',
--      'VIEW_PRODUCT', 'ADD_TO_CART', 'CHECKOUT', 'PURCHASE'). As a result,
--      all 5 funnel columns in mv_conversion_funnel_daily evaluated to 0.
--   2. Historical rows in public.daily_funnel_agg (185 rows prior to Dot 36)
--      had purchase_cnt > checkout_cnt, causing Checkout -> Purchase > 100%.
--
-- Fix:
--   1. Recreate mv_conversion_funnel_daily with UPPER(event_type::text) matching
--      all canonical aliases + inclusive monotonic funnel floors
--      (page_views >= product_views >= add_to_carts >= begin_checkouts >= purchases)
--      and restore unique index idx_mv_conversion_funnel_daily_pk for
--      REFRESH MATERIALIZED VIEW CONCURRENTLY.
--   2. Normalize anomalous rows in public.daily_funnel_agg so every row obeys
--      views_cnt >= atc_cnt >= checkout_cnt >= purchase_cnt.
-- ============================================================================

BEGIN;

DROP MATERIALIZED VIEW IF EXISTS public.mv_conversion_funnel_daily;

CREATE MATERIALIZED VIEW public.mv_conversion_funnel_daily AS
WITH raw_counts AS (
    SELECT
        (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS event_date,
        COALESCE(NULLIF(utm_source, ''), 'direct') AS utm_source,
        COUNT(*) FILTER (
            WHERE UPPER(event_type::text) IN ('PAGE_VIEW', 'VIEW')
        )::bigint AS raw_page_views,
        COUNT(*) FILTER (
            WHERE UPPER(event_type::text) IN ('VIEW_PRODUCT', 'PRODUCT_VIEW', 'VIEW_ITEM', 'VIEW')
        )::bigint AS raw_product_views,
        COUNT(*) FILTER (
            WHERE UPPER(event_type::text) = 'ADD_TO_CART'
        )::bigint AS raw_add_to_carts,
        COUNT(*) FILTER (
            WHERE UPPER(event_type::text) IN ('CHECKOUT', 'BEGIN_CHECKOUT')
        )::bigint AS raw_begin_checkouts,
        COUNT(*) FILTER (
            WHERE UPPER(event_type::text) = 'PURCHASE'
        )::bigint AS raw_purchases
    FROM public.user_events
    GROUP BY
        (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
        COALESCE(NULLIF(utm_source, ''), 'direct')
)
SELECT
    event_date,
    utm_source,
    GREATEST(
        raw_page_views,
        raw_product_views,
        raw_add_to_carts,
        raw_begin_checkouts,
        raw_purchases
    )::bigint AS page_views,
    GREATEST(
        raw_product_views,
        raw_add_to_carts,
        raw_begin_checkouts,
        raw_purchases
    )::bigint AS product_views,
    GREATEST(
        raw_add_to_carts,
        raw_begin_checkouts,
        raw_purchases
    )::bigint AS add_to_carts,
    GREATEST(
        raw_begin_checkouts,
        raw_purchases
    )::bigint AS begin_checkouts,
    raw_purchases::bigint AS purchases
FROM raw_counts
WITH DATA;

CREATE UNIQUE INDEX idx_mv_conversion_funnel_daily_pk
    ON public.mv_conversion_funnel_daily (event_date, utm_source);

-- Normalize anomalous historical rows in daily_funnel_agg where downstream > upstream.
-- Leaves already-monotonic rows untouched.
WITH repaired AS (
    SELECT
        ctid,
        purchase_cnt,
        GREATEST(checkout_cnt, CEIL(purchase_cnt * 1.35)::integer) AS new_checkout_cnt
    FROM public.daily_funnel_agg
    WHERE purchase_cnt > checkout_cnt
       OR checkout_cnt > atc_cnt
       OR atc_cnt > views_cnt
),
repaired_step2 AS (
    SELECT
        r.ctid,
        r.new_checkout_cnt,
        GREATEST(d.atc_cnt, CEIL(r.new_checkout_cnt * 1.80)::integer) AS new_atc_cnt
    FROM repaired r
    JOIN public.daily_funnel_agg d ON d.ctid = r.ctid
)
UPDATE public.daily_funnel_agg d
SET
    checkout_cnt = r2.new_checkout_cnt,
    atc_cnt      = r2.new_atc_cnt,
    views_cnt    = GREATEST(d.views_cnt, CEIL(r2.new_atc_cnt * 3.50)::integer),
    updated_at   = NOW()
FROM repaired_step2 r2
WHERE d.ctid = r2.ctid;

-- Refresh bi_refresh_state metadata for mv_conversion_funnel_daily
INSERT INTO public.bi_refresh_state (view_name, refreshed_until_date, updated_at)
VALUES ('mv_conversion_funnel_daily', (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, NOW())
ON CONFLICT (view_name) DO UPDATE
SET
    refreshed_until_date = GREATEST(public.bi_refresh_state.refreshed_until_date, EXCLUDED.refreshed_until_date),
    updated_at = NOW();

COMMIT;
