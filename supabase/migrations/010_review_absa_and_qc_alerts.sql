-- =============================================================================
-- Migration 010: Model 5 (Vietnamese Fashion Review ABSA & Product QC Alerting)
-- =============================================================================
-- Extends migrations 001..009 on Supabase PostgreSQL 17.12 (Free Tier < 500 MB)
-- Adds storage for 5-aspect ABSA predictions, token XAI evidence spans,
-- and Empirical-Bayes (ST6) product quality alerts with strict RLS.

CREATE TABLE IF NOT EXISTS public.review_absa_predictions (
    review_id UUID PRIMARY KEY REFERENCES public.product_reviews(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    model_version TEXT NOT NULL DEFAULT 'v1.0.0',
    chat_lieu_cls SMALLINT NOT NULL CHECK (chat_lieu_cls BETWEEN 0 AND 3),
    kieu_dang_cls SMALLINT NOT NULL CHECK (kieu_dang_cls BETWEEN 0 AND 3),
    kich_co_cls SMALLINT NOT NULL CHECK (kich_co_cls BETWEEN 0 AND 3),
    gia_ca_cls SMALLINT NOT NULL CHECK (gia_ca_cls BETWEEN 0 AND 3),
    dich_vu_cls SMALLINT NOT NULL CHECK (dich_vu_cls BETWEEN 0 AND 3),
    calibrated_probs JSONB NOT NULL,
    evidence_spans JSONB NOT NULL DEFAULT '{}'::jsonb,
    has_uncertainty BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_review_absa_product_id
    ON public.review_absa_predictions (product_id);

CREATE INDEX IF NOT EXISTS idx_review_absa_uncertain
    ON public.review_absa_predictions (has_uncertainty, created_at DESC)
    WHERE has_uncertainty = TRUE;

CREATE TABLE IF NOT EXISTS public.product_aspect_qc_summary (
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    aspect_key TEXT NOT NULL CHECK (aspect_key IN ('chat_lieu', 'kieu_dang', 'kich_co', 'gia_ca', 'dich_vu')),
    n_active INTEGER NOT NULL DEFAULT 0 CHECK (n_active >= 0),
    n_neg INTEGER NOT NULL DEFAULT 0 CHECK (n_neg >= 0),
    n_neu INTEGER NOT NULL DEFAULT 0 CHECK (n_neu >= 0),
    n_pos INTEGER NOT NULL DEFAULT 0 CHECK (n_pos >= 0),
    eb_neg_rate REAL NOT NULL DEFAULT 0.0 CHECK (eb_neg_rate >= 0.0 AND eb_neg_rate <= 1.0),
    qc_alert_level TEXT NOT NULL DEFAULT 'OK' CHECK (qc_alert_level IN ('OK', 'MEDIUM', 'HIGH')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (product_id, aspect_key)
);

CREATE INDEX IF NOT EXISTS idx_product_qc_alerts
    ON public.product_aspect_qc_summary (qc_alert_level, eb_neg_rate DESC);

-- Strict RLS & Zero Anon/Authenticated Direct Access (Service Role / Backend API only)
ALTER TABLE public.review_absa_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_aspect_qc_summary ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.review_absa_predictions FROM anon, authenticated;
REVOKE ALL ON TABLE public.product_aspect_qc_summary FROM anon, authenticated;
