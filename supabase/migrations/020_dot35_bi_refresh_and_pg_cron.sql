-- ============================================================================
-- Migration 020: Daily BI Materialized View Refresh & Funnel Rollup (Đợt 35)
-- ============================================================================
-- Purpose:
--   1. Persist daily funnel aggregates from `public.user_events` into
--      `public.daily_funnel_agg` BEFORE the 60-day TTL purge (`koma_ttl_user_events_60d`
--      at 03:15 UTC) so historical conversion data is never lost.
--   2. Refresh all 7 BI Materialized Views and track all 7 in `public.bi_refresh_state`
--      (closing the 6-vs-7 MV tracking gap by including `mv_conversion_funnel_daily`).
--   3. Schedule `pg_cron` job `koma_refresh_bi_views_daily` at 02:30 UTC daily.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_daily_funnel_agg_and_bi_state()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_mv_name text;
    v_mv_names text[] := ARRAY[
        'mv_branch_margin_daily',
        'mv_conversion_funnel_daily',
        'mv_customer_cohort_monthly',
        'mv_daily_channel_revenue',
        'mv_inventory_health_daily',
        'mv_marketplace_payout_daily',
        'mv_sku_velocity_7d'
    ];
BEGIN
    -- Roll up live/real user_events into daily_funnel_agg before TTL purge
    INSERT INTO public.daily_funnel_agg (
        event_date,
        source_surface,
        event_source,
        views_cnt,
        atc_cnt,
        checkout_cnt,
        purchase_cnt,
        updated_at
    )
    SELECT
        (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS event_date,
        COALESCE(NULLIF(trim(source_surface), ''), 'storefront') AS source_surface,
        COALESCE(NULLIF(trim(event_source), ''), 'live_web') AS event_source,
        COUNT(*) FILTER (WHERE event_type IN ('VIEW_PRODUCT', 'PAGE_VIEW'))::bigint AS views_cnt,
        COUNT(*) FILTER (WHERE event_type = 'ADD_TO_CART')::bigint AS atc_cnt,
        COUNT(*) FILTER (WHERE event_type = 'CHECKOUT')::bigint AS checkout_cnt,
        COUNT(*) FILTER (WHERE event_type = 'PURCHASE')::bigint AS purchase_cnt,
        now() AS updated_at
    FROM public.user_events
    WHERE created_at >= now() - interval '60 days'
    GROUP BY 1, 2, 3
    ON CONFLICT (event_date, source_surface, event_source)
    DO UPDATE SET
        views_cnt = EXCLUDED.views_cnt,
        atc_cnt = EXCLUDED.atc_cnt,
        checkout_cnt = EXCLUDED.checkout_cnt,
        purchase_cnt = EXCLUDED.purchase_cnt,
        updated_at = now();

    -- Track freshness for all 7 BI Materialized Views
    FOREACH v_mv_name IN ARRAY v_mv_names LOOP
        INSERT INTO public.bi_refresh_state (view_name, refreshed_until_date, updated_at)
        VALUES (v_mv_name, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, now())
        ON CONFLICT (view_name)
        DO UPDATE SET
            refreshed_until_date = EXCLUDED.refreshed_until_date,
            updated_at = now();
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_all_bi_views()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.sync_daily_funnel_agg_and_bi_state();

    REFRESH MATERIALIZED VIEW public.mv_daily_channel_revenue;
    REFRESH MATERIALIZED VIEW public.mv_branch_margin_daily;
    REFRESH MATERIALIZED VIEW public.mv_conversion_funnel_daily;
    REFRESH MATERIALIZED VIEW public.mv_customer_cohort_monthly;
    REFRESH MATERIALIZED VIEW public.mv_inventory_health_daily;
    REFRESH MATERIALIZED VIEW public.mv_marketplace_payout_daily;
    REFRESH MATERIALIZED VIEW public.mv_sku_velocity_7d;
END;
$$;

-- Schedule daily BI refresh at 02:30 UTC (09:30 ICT), 45 min before user_events 60d TTL purge
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'koma_refresh_bi_views_daily';

        PERFORM cron.schedule(
            'koma_refresh_bi_views_daily',
            '30 2 * * *',
            $cmd$SELECT public.refresh_all_bi_views();$cmd$
        );
    END IF;
END;
$$;
