-- Ensure RFC 9562 uuidv7() exists on PostgreSQL 17 (uses native uuidv7() on PG 18+)
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'uuidv7' AND p.pronargs = 0
  ) THEN
    CREATE FUNCTION public.uuidv7() RETURNS uuid
    LANGUAGE plpgsql
    VOLATILE
    SET search_path = public, extensions
    AS $fn$
    DECLARE
      ts_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
      rnd bytea := extensions.gen_random_bytes(10);
      b bytea := substring(int8send(ts_ms) FROM 3 FOR 6) || rnd;
    BEGIN
      b := set_byte(b, 6, (get_byte(b, 6) & 15) | 112); -- version 7
      b := set_byte(b, 8, (get_byte(b, 8) & 63) | 128); -- variant RFC 9562
      RETURN encode(b, 'hex')::uuid;
    END;
    $fn$;
  END IF;
END;
$$;

-- KOMA STUDIO — 25 SSOT Tables (PostgreSQL 18 / Supabase Free)
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1..4: Catalog & Vector
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES public.categories(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  category_id UUID NOT NULL REFERENCES public.categories(id),
  spu_code TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  embedding extensions.vector(768),
  embedding_model_version TEXT NOT NULL DEFAULT 'siglip-v0',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT UNIQUE NOT NULL,
  ean13 TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL,
  size TEXT NOT NULL,
  list_price BIGINT NOT NULL CHECK (list_price >= 0),
  sale_price BIGINT NOT NULL CHECK (sale_price >= 0),
  unit_cost BIGINT NOT NULL CHECK (unit_cost >= 0),
  vat_rate NUMERIC(4,2) NOT NULL DEFAULT 0.08,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);

-- 5..9: Warehouses, Inventory & Transfers
CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  is_hub BOOLEAN NOT NULL DEFAULT FALSE,
  is_virtual BOOLEAN NOT NULL DEFAULT FALSE,
  pos_terminal_code TEXT
);

CREATE TABLE IF NOT EXISTS public.inventory_balances (
  variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  on_hand INT NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved INT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  available INT GENERATED ALWAYS AS (on_hand - reserved) STORED CHECK (available >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (variant_id, warehouse_id)
) WITH (fillfactor = 75);

CREATE TABLE IF NOT EXISTS public.inventory_ledger (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  delta_on_hand INT NOT NULL DEFAULT 0,
  delta_reserved INT NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  ref_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  from_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  to_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  status TEXT NOT NULL,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.transfer_discrepancies (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  transfer_id UUID NOT NULL REFERENCES public.stock_transfers(id),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  qty_diff INT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10..11: Users & Consent (Law 91/2025)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  email TEXT UNIQUE NOT NULL,
  phone_hmac TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'CUSTOMER',
  branch_id UUID REFERENCES public.warehouses(id),
  is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,
  anonymized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.consent_logs (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id UUID NOT NULL REFERENCES public.users(id),
  purpose TEXT NOT NULL,
  granted BOOLEAN NOT NULL,
  ip_hmac TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12..15: Carts, Reservations, Orders & Items
CREATE TABLE IF NOT EXISTS public.carts (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id UUID REFERENCES public.users(id),
  session_token TEXT,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_reservations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  order_id UUID,
  qty INT NOT NULL CHECK (qty > 0),
  status TEXT NOT NULL DEFAULT 'HELD',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_code TEXT UNIQUE NOT NULL,
  user_id UUID REFERENCES public.users(id),
  channel TEXT NOT NULL,
  fulfillment_method TEXT NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  cashier_id UUID REFERENCES public.users(id),
  status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  subtotal_vnd BIGINT NOT NULL DEFAULT 0,
  discount_amount BIGINT NOT NULL DEFAULT 0,
  shipping_fee_vnd BIGINT NOT NULL DEFAULT 0,
  platform_fee_vnd BIGINT NOT NULL DEFAULT 0,
  platform_tax_withheld_vnd BIGINT NOT NULL DEFAULT 0,
  total_vnd BIGINT NOT NULL DEFAULT 0,
  shipping_recipient TEXT,
  shipping_address TEXT,
  ip_hmac TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
) WITH (fillfactor = 75);

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  qty INT NOT NULL CHECK (qty > 0),
  unit_price BIGINT NOT NULL,
  unit_cost BIGINT NOT NULL,
  vat_rate NUMERIC(4,2) NOT NULL DEFAULT 0.08,
  vat_amount BIGINT NOT NULL DEFAULT 0,
  voucher_discount_allocated BIGINT NOT NULL DEFAULT 0
);

-- 16..18: Payments & RMA
CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES public.orders(id),
  provider TEXT NOT NULL,
  payos_order_code BIGINT UNIQUE,
  idempotency_key TEXT NOT NULL,
  amount_vnd BIGINT NOT NULL CHECK (amount_vnd >= 0),
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.payment_ledger (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES public.orders(id),
  attempt_id UUID REFERENCES public.payment_attempts(id),
  entry_type TEXT NOT NULL,
  signed_amount_vnd BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.returns_exchanges (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  order_id UUID NOT NULL REFERENCES public.orders(id),
  processed_by UUID REFERENCES public.users(id),
  branch_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  is_defective BOOLEAN NOT NULL DEFAULT FALSE,
  refund_vnd BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19..21: Reviews, CMS & Vouchers
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id),
  order_id UUID REFERENCES public.orders(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cms_banners (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  title TEXT NOT NULL,
  image_key TEXT NOT NULL,
  target_url TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS public.vouchers (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  code TEXT UNIQUE NOT NULL,
  discount_type TEXT NOT NULL,
  discount_value BIGINT NOT NULL,
  min_order_vnd BIGINT NOT NULL DEFAULT 0,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 22..25: Tracking, AI, BI Watermark & Audit Hash-Chain
CREATE TABLE IF NOT EXISTS public.user_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id UUID REFERENCES public.users(id),
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source_surface TEXT NOT NULL DEFAULT 'storefront',
  rec_request_id UUID,
  variant_id UUID REFERENCES public.product_variants(id),
  ip_hmac TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_insights (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  insight_type TEXT NOT NULL,
  target_id UUID,
  run_id UUID NOT NULL,
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  score DOUBLE PRECISION,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bi_refresh_state (
  view_name TEXT PRIMARY KEY,
  refreshed_until_date DATE NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_events (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  actor_id UUID,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
