-- 006_security_indexes_mv_hardening.sql
-- Hardens RLS, RPC privileges, MV filters (exclude virtual quarantine & returned orders),
-- search_path hygiene, and missing FK/query indexes discovered by the 10-agent forensic audit.

-- 1. Harden SECURITY DEFINER RPC anonymize_user_account & invalidate password_hash
CREATE OR REPLACE FUNCTION public.anonymize_user_account(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_anon_tag TEXT := encode(extensions.digest(p_user_id::text || clock_timestamp()::text, 'sha256'), 'hex');
BEGIN
    UPDATE public.users
    SET email = 'anon_' || left(v_anon_tag, 16) || '@anonymized.koma.local',
        full_name = 'Người dùng đã ẩn danh',
        phone_hmac = 'ANON_' || left(v_anon_tag, 32),
        password_hash = '!ANONYMIZED_LOCKED',
        is_anonymized = TRUE,
        anonymized_at = NOW()
    WHERE id = p_user_id AND is_anonymized = FALSE;

    UPDATE public.orders
    SET shipping_recipient = 'Đã ẩn danh',
        shipping_address = 'Đã ẩn danh theo Luật BVDLCN 91/2025'
    WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.anonymize_user_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anonymize_user_account(UUID) TO service_role;

-- 2. Pin search_path on audit immutability trigger function
CREATE OR REPLACE FUNCTION public.prevent_audit_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'public.audit_events is append-only and immutable';
END;
$$;

-- 3. Lock down residual table/schema privileges & enable RLS on all 26 public tables
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;

REVOKE ALL ON SCHEMA ml_eval FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA ml_eval FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA ml_eval TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ml_eval TO service_role;

DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
    END LOOP;
END;
$$;

-- 4. Enforce security_invoker on v_recsys_events
ALTER VIEW public.v_recsys_events SET (security_invoker = true);
REVOKE ALL ON public.v_recsys_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_recsys_events TO service_role;

-- 5. Drop duplicate index & add high-impact FK / storefront query indexes
DROP INDEX IF EXISTS public.idx_inventory_balances_variant_wh;

CREATE INDEX IF NOT EXISTS idx_orders_user_created
    ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id
    ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_order_id
    ON public.payment_attempts (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_ledger_order_id
    ON public.payment_ledger (order_id);
CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
    ON public.product_reviews (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_wh_avail
    ON public.inventory_balances (warehouse_id, variant_id)
    WHERE available > 0;
CREATE INDEX IF NOT EXISTS idx_product_variants_product_active
    ON public.product_variants (product_id)
    WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_product_images_primary
    ON public.product_images (product_id)
    WHERE is_primary = TRUE;

-- 6. Fix mv_inventory_health_daily (exclude virtual QUARANTINE/IN-TRANSIT warehouses)
DROP MATERIALIZED VIEW IF EXISTS public.mv_inventory_health_daily;
CREATE MATERIALIZED VIEW public.mv_inventory_health_daily AS
SELECT
    b.warehouse_id,
    w.code AS warehouse_code,
    count(*)::bigint AS total_skus,
    count(*) FILTER (WHERE b.available = 0)::bigint AS stockout_skus,
    count(*) FILTER (WHERE b.available BETWEEN 1 AND 3)::bigint AS low_stock_skus,
    coalesce(sum(b.on_hand * v.unit_cost), 0)::bigint AS inventory_value_vnd
FROM public.inventory_balances b
JOIN public.warehouses w ON w.id = b.warehouse_id
JOIN public.product_variants v ON v.id = b.variant_id
WHERE w.is_virtual = FALSE
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_inv_health_pk
    ON public.mv_inventory_health_daily (warehouse_id);

-- 7. Align mv_daily_channel_revenue with other BI MVs (exclude RETURNED orders)
DROP MATERIALIZED VIEW IF EXISTS public.mv_daily_channel_revenue;
CREATE MATERIALIZED VIEW public.mv_daily_channel_revenue AS
SELECT
    date_trunc('day', created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS revenue_date,
    channel,
    count(*)::bigint AS order_count,
    coalesce(sum(subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
    coalesce(sum(discount_amount), 0)::bigint AS discount_total_vnd,
    coalesce(sum(total_vnd), 0)::bigint AS gross_revenue_vnd
FROM public.orders
WHERE status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_daily_rev_pk
    ON public.mv_daily_channel_revenue (revenue_date, channel);
