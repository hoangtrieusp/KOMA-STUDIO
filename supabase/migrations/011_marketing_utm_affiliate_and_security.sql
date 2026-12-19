-- Migration 011: Digital Marketing (UTM / Affiliate), Store Map Coordinates,
-- Digital Receipt Signatures & Conversion Funnel MV (Rubric A/B/C Complete)

-- 1. Storefront & BOPIS Store Locator coordinates on warehouses
ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS opening_hours TEXT;

UPDATE public.warehouses
SET
  address = COALESCE(address, 'Khu Công Nghệ Cao, TP. Thủ Đức, TP. Hồ Chí Minh'),
  latitude = COALESCE(latitude, 10.8411),
  longitude = COALESCE(longitude, 106.8099),
  opening_hours = COALESCE(opening_hours, '08:00-18:00 (Kho tổng)')
WHERE code = 'HUB-HCM';

UPDATE public.warehouses
SET
  address = COALESCE(address, '68 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh'),
  latitude = COALESCE(latitude, 10.7744),
  longitude = COALESCE(longitude, 106.7034),
  opening_hours = COALESCE(opening_hours, '09:00-22:00')
WHERE code = 'HCM-Q1';

UPDATE public.warehouses
SET
  address = COALESCE(address, '216 Võ Văn Ngân, TP. Thủ Đức, TP. Hồ Chí Minh'),
  latitude = COALESCE(latitude, 10.8506),
  longitude = COALESCE(longitude, 106.7654),
  opening_hours = COALESCE(opening_hours, '09:00-22:00 (Hỗ trợ BOPIS)')
WHERE code = 'HCM-TD';

UPDATE public.warehouses
SET
  address = COALESCE(address, '241 Xuân Thủy, Cầu Giấy, Hà Nội'),
  latitude = COALESCE(latitude, 21.0369),
  longitude = COALESCE(longitude, 105.7826),
  opening_hours = COALESCE(opening_hours, '09:00-22:00')
WHERE code = 'HN-CG';

-- 2. UTM & Affiliate attribution columns on user_events and orders + receipt_signature
ALTER TABLE public.user_events
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS utm_content TEXT,
  ADD COLUMN IF NOT EXISTS ref_code TEXT;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS ref_code TEXT,
  ADD COLUMN IF NOT EXISTS receipt_signature TEXT;

CREATE INDEX IF NOT EXISTS idx_user_events_funnel_utm
  ON public.user_events (created_at DESC, event_type, utm_source);

CREATE INDEX IF NOT EXISTS idx_orders_ref_code
  ON public.orders (ref_code)
  WHERE ref_code IS NOT NULL;

-- 3. Affiliate partners & commission attributions (BIGINT VND, strict RLS)
CREATE TABLE IF NOT EXISTS public.affiliate_partners (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  code TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  user_id UUID REFERENCES public.users(id),
  commission_rate_bps INTEGER NOT NULL DEFAULT 500 CHECK (commission_rate_bps BETWEEN 0 AND 3000),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.affiliate_attributions (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  partner_id UUID NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE CASCADE,
  order_id UUID UNIQUE NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  ref_code TEXT NOT NULL,
  order_net_vnd BIGINT NOT NULL DEFAULT 0,
  commission_vnd BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PAID', 'VOIDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.affiliate_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_attributions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.affiliate_partners FROM anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_attributions FROM anon, authenticated;

-- 4. Conversion Funnel Materialized View for Interactive Analytics Dashboard
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_conversion_funnel_daily AS
SELECT
  (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS event_date,
  COALESCE(NULLIF(utm_source, ''), 'direct') AS utm_source,
  COUNT(*) FILTER (WHERE event_type IN ('page_view', 'view')) AS page_views,
  COUNT(*) FILTER (WHERE event_type IN ('product_view', 'view_item', 'view')) AS product_views,
  COUNT(*) FILTER (WHERE event_type = 'add_to_cart') AS add_to_carts,
  COUNT(*) FILTER (WHERE event_type = 'begin_checkout') AS begin_checkouts,
  COUNT(*) FILTER (WHERE event_type = 'purchase') AS purchases
FROM public.user_events
GROUP BY 1, 2
WITH DATA;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_conversion_funnel_daily_pk
  ON public.mv_conversion_funnel_daily (event_date, utm_source);

REVOKE ALL ON TABLE public.mv_conversion_funnel_daily FROM anon, authenticated;
