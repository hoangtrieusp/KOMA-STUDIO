-- Migration 019 (Dot 26): VAT 10% default (01/01/2027), PDPL consent_logs expansion & RLS revoke

-- 1. Defense-in-depth REVOKE ALL on newsletter_subscribers (matches migrations 006-015)
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.newsletter_subscribers FROM PUBLIC, anon, authenticated;

-- 2. Expand consent_logs for anonymous cookie/pixel consent (ND 356/2025 & ND 330/2026)
ALTER TABLE public.consent_logs
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.consent_logs
  ADD COLUMN IF NOT EXISTS anon_id TEXT,
  ADD COLUMN IF NOT EXISTS policy_version TEXT NOT NULL DEFAULT '2026-12-v1',
  ADD COLUMN IF NOT EXISTS source_ui TEXT NOT NULL DEFAULT 'web';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_consent_logs_subject'
      AND conrelid = 'public.consent_logs'::regclass
  ) THEN
    ALTER TABLE public.consent_logs
      ADD CONSTRAINT chk_consent_logs_subject
      CHECK (user_id IS NOT NULL OR anon_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_consent_logs_anon_created
  ON public.consent_logs (anon_id, created_at DESC)
  WHERE anon_id IS NOT NULL;

ALTER TABLE public.consent_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.consent_logs FROM PUBLIC, anon, authenticated;

-- 3. Prepare database column defaults for 2027-01-01 VAT reversion (8% -> 10%)
-- Existing 2026 order_items rows remain untouched.
ALTER TABLE public.product_variants
  ALTER COLUMN vat_rate SET DEFAULT 0.10;

ALTER TABLE public.order_items
  ALTER COLUMN vat_rate SET DEFAULT 0.10;
