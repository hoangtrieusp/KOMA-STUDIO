-- Migration 014: PayOS QR fields & provider_tx_id unique index on payment_attempts (PR-3)

ALTER TABLE public.payment_attempts
  ADD COLUMN IF NOT EXISTS checkout_url TEXT,
  ADD COLUMN IF NOT EXISTS qr_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_attempts_provider_tx_id
  ON public.payment_attempts (provider_tx_id)
  WHERE provider_tx_id IS NOT NULL;
