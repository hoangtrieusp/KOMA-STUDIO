-- Migration 017: Add device_type to user_events, remove duplicate refresh_tokens index,
-- and add missing hot-path foreign-key indexes flagged by Supabase Advisor.

ALTER TABLE public.user_events
  ADD COLUMN IF NOT EXISTS device_type TEXT NOT NULL DEFAULT 'desktop';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_events_device_type_check'
      AND conrelid = 'public.user_events'::regclass
  ) THEN
    ALTER TABLE public.user_events
      ADD CONSTRAINT user_events_device_type_check
      CHECK (device_type IN ('desktop', 'mobile', 'tablet', 'unknown'));
  END IF;
END $$;

-- Drop duplicate index on refresh_tokens (keep idx_refresh_tokens_active_user)
DROP INDEX IF EXISTS public.idx_refresh_tokens_user_active;

-- Hot-path foreign-key & telemetry indexes
CREATE INDEX IF NOT EXISTS idx_stock_reservations_variant_id
  ON public.stock_reservations (variant_id);

CREATE INDEX IF NOT EXISTS idx_stock_reservations_warehouse_id
  ON public.stock_reservations (warehouse_id);

CREATE INDEX IF NOT EXISTS idx_return_exchange_items_return_exchange_id
  ON public.return_exchange_items (return_exchange_id);

CREATE INDEX IF NOT EXISTS idx_return_exchange_items_order_item_id
  ON public.return_exchange_items (order_item_id);

CREATE INDEX IF NOT EXISTS idx_return_exchange_items_variant_id
  ON public.return_exchange_items (variant_id);

CREATE INDEX IF NOT EXISTS idx_returns_exchanges_branch_warehouse_id
  ON public.returns_exchanges (branch_warehouse_id);

CREATE INDEX IF NOT EXISTS idx_user_events_variant_id
  ON public.user_events (variant_id)
  WHERE variant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_events_device_type
  ON public.user_events (device_type);

CREATE INDEX IF NOT EXISTS idx_product_reviews_order_id
  ON public.product_reviews (order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_reviews_user_id
  ON public.product_reviews (user_id);

CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_order_id
  ON public.voucher_redemptions (order_id);

CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_user_id
  ON public.voucher_redemptions (user_id);

CREATE INDEX IF NOT EXISTS idx_product_images_variant_id
  ON public.product_images (variant_id)
  WHERE variant_id IS NOT NULL;