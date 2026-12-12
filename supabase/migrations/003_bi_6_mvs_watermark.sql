CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_daily_channel_revenue AS
SELECT
    date_trunc('day', created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS revenue_date,
    channel,
    count(*)::bigint AS order_count,
    coalesce(sum(total_vnd), 0)::bigint AS gross_revenue_vnd,
    coalesce(sum(platform_fee_vnd + platform_tax_withheld_vnd), 0)::bigint AS platform_deductions_vnd
FROM public.orders
WHERE status NOT IN ('CANCELLED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_daily_channel_revenue
    ON public.mv_daily_channel_revenue (revenue_date, channel);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_sku_velocity_7d AS
SELECT
    oi.variant_id,
    o.warehouse_id,
    coalesce(sum(oi.qty), 0)::bigint AS units_sold_7d,
    coalesce(sum(oi.qty * oi.unit_price - oi.voucher_discount_allocated), 0)::bigint AS net_sales_7d_vnd
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
  AND o.created_at >= (SELECT max(refreshed_until_date) - interval '7 days' FROM public.bi_refresh_state)
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_sku_velocity_7d
    ON public.mv_sku_velocity_7d (variant_id, warehouse_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_branch_margin_daily AS
SELECT
    date_trunc('day', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS order_date,
    o.warehouse_id,
    coalesce(sum(oi.qty * oi.unit_price - oi.voucher_discount_allocated), 0)::bigint AS net_revenue_vnd,
    coalesce(sum(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_branch_margin_daily
    ON public.mv_branch_margin_daily (order_date, warehouse_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_marketplace_payout_daily AS
SELECT
    date_trunc('day', created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS order_date,
    channel,
    coalesce(sum(total_vnd), 0)::bigint AS gross_vnd,
    coalesce(sum(platform_fee_vnd), 0)::bigint AS fee_vnd,
    coalesce(sum(platform_tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd,
    coalesce(sum(total_vnd - platform_fee_vnd - platform_tax_withheld_vnd), 0)::bigint AS net_payout_vnd
FROM public.orders
WHERE channel IN ('SHOPEE', 'TIKTOK') AND status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_marketplace_payout_daily
    ON public.mv_marketplace_payout_daily (order_date, channel);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_inventory_health_daily AS
SELECT
    b.warehouse_id,
    w.code AS warehouse_code,
    count(*)::bigint AS total_skus,
    count(*) FILTER (WHERE b.available = 0)::bigint AS stockout_skus,
    count(*) FILTER (WHERE b.available BETWEEN 1 AND 5)::bigint AS low_stock_skus,
    coalesce(sum(b.on_hand * v.unit_cost), 0)::bigint AS inventory_value_vnd
FROM public.inventory_balances b
JOIN public.warehouses w ON w.id = b.warehouse_id
JOIN public.product_variants v ON v.id = b.variant_id
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_inventory_health_daily
    ON public.mv_inventory_health_daily (warehouse_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_customer_cohort_monthly AS
SELECT
    date_trunc('month', first_order_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS cohort_month,
    count(*)::bigint AS customer_count,
    coalesce(sum(lifetime_vnd), 0)::bigint AS cohort_ltv_vnd
FROM (
    SELECT
        user_id,
        min(created_at) AS first_order_at,
        sum(total_vnd) AS lifetime_vnd
    FROM public.orders
    WHERE user_id IS NOT NULL AND status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY user_id
) t
GROUP BY 1
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_customer_cohort_monthly
    ON public.mv_customer_cohort_monthly (cohort_month);
