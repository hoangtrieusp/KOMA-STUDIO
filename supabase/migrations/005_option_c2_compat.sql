-- KOMA STUDIO — Option C2 (Smart Hybrid C) Additive Backward-Compatible Migration
-- Preserves all 25 SSOT tables and existing API contracts for SV2/SV3.

-- 1. Provenance & Legal Clean-Room columns on products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS license_tier TEXT NOT NULL DEFAULT 'NC_DEMO',
  ADD COLUMN IF NOT EXISTS source_adapter TEXT NOT NULL DEFAULT 'hm_hybrid_c2',
  ADD COLUMN IF NOT EXISTS external_ref TEXT,
  ADD COLUMN IF NOT EXISTS embedding_half extensions.halfvec(768);

CREATE INDEX IF NOT EXISTS idx_products_source_ref
  ON public.products (source_adapter, external_ref)
  WHERE external_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_embedding_half_hnsw
  ON public.products
  USING hnsw (embedding_half extensions.halfvec_cosine_ops)
  WHERE embedding_half IS NOT NULL AND is_active = TRUE;

-- 2. Variant-level swatch linkage on product_images
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS image_role TEXT NOT NULL DEFAULT 'studio_primary';

CREATE INDEX IF NOT EXISTS idx_product_images_variant
  ON public.product_images (product_id, variant_id, sort_order);

-- 3. Leak-free event_source tagging on user_events (hard-blocks synthetic_funnel from RecSys)
ALTER TABLE public.user_events
  ADD COLUMN IF NOT EXISTS event_source TEXT NOT NULL DEFAULT 'live_web';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_events_source'
  ) THEN
    ALTER TABLE public.user_events
      ADD CONSTRAINT chk_user_events_source
      CHECK (event_source IN ('real_hm', 'synthetic_funnel', 'live_web'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_user_events_source_created
  ON public.user_events (event_source, created_at DESC);

CREATE OR REPLACE VIEW public.v_recsys_events AS
SELECT
  id,
  user_id,
  session_id,
  event_type,
  source_surface,
  rec_request_id,
  variant_id,
  ip_hmac,
  event_source,
  created_at
FROM public.user_events
WHERE event_source IN ('real_hm', 'live_web');

-- 4. Daily funnel rollup table (persists historical BI funnel before 60d raw user_events TTL)
CREATE TABLE IF NOT EXISTS public.daily_funnel_agg (
  event_date DATE NOT NULL,
  source_surface TEXT NOT NULL,
  event_source TEXT NOT NULL,
  views_cnt INT NOT NULL DEFAULT 0,
  atc_cnt INT NOT NULL DEFAULT 0,
  checkout_cnt INT NOT NULL DEFAULT 0,
  purchase_cnt INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_date, source_surface, event_source)
);

-- 5. Isolated ml_eval schema for Red-Team anomaly ground truth & RecSys holdout splits
CREATE SCHEMA IF NOT EXISTS ml_eval;

CREATE TABLE IF NOT EXISTS ml_eval.anomaly_ground_truth (
  id UUID PRIMARY KEY DEFAULT public.uuidv7(),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  anomaly_type TEXT NOT NULL,
  is_anomaly BOOLEAN NOT NULL,
  is_hard_negative BOOLEAN NOT NULL DEFAULT FALSE,
  severity TEXT NOT NULL DEFAULT 'medium',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ml_eval_anomaly_entity
  ON ml_eval.anomaly_ground_truth (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS ml_eval.recsys_eval_splits (
  order_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  split TEXT NOT NULL CHECK (split IN ('train', 'val', 'test')),
  event_ts TIMESTAMPTZ NOT NULL
);
