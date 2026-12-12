-- Migration 008: Phase 2 Hardening, E2E Schema, AI Serving, BI Refund Accuracy & PDPL Security
-- Safe for both live Supabase (PostgreSQL 17.12) and clean replay via `npm run db:migrate:all`.

BEGIN;

-- ============================================================================
-- 1. Extensions & Virtual Quarantine Warehouse
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

INSERT INTO public.warehouses (code, name, is_hub, is_virtual)
VALUES ('HUB-HCM-QUARANTINE', 'Kho Cách Ly Hàng Lỗi HCM (Ảo)', FALSE, TRUE)
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- 2. Stock Reservations Hardening
-- ============================================================================
ALTER TABLE public.stock_reservations
    ALTER COLUMN status SET DEFAULT 'ACTIVE';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stock_reservations_status') THEN
        ALTER TABLE public.stock_reservations
            ADD CONSTRAINT chk_stock_reservations_status
            CHECK (status IN ('ACTIVE', 'COMMITTED', 'RELEASED', 'EXPIRED'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_stock_reservations_order_id') THEN
        ALTER TABLE public.stock_reservations
            ADD CONSTRAINT fk_stock_reservations_order_id
            FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
    END IF;
END;
$$;

-- ============================================================================
-- 3. Hardened Atomic Inventory RPCs (Backwards-Compatible Signatures + Batch)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reserve_stock_atomic(
    p_variant_id UUID,
    p_warehouse_id UUID,
    p_qty INTEGER,
    p_order_id UUID DEFAULT NULL,
    p_ttl_minutes INTEGER DEFAULT 15
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_is_virtual BOOLEAN;
    v_on_hand INTEGER;
    v_reserved INTEGER;
    v_reservation_id UUID;
BEGIN
    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'INVALID_QTY' USING ERRCODE = 'P0001';
    END IF;

    SELECT w.is_virtual
      INTO v_is_virtual
      FROM public.warehouses w
     WHERE w.id = p_warehouse_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_is_virtual THEN
        RAISE EXCEPTION 'VIRTUAL_WAREHOUSE_FORBIDDEN' USING ERRCODE = 'P0005';
    END IF;

    SELECT b.on_hand, b.reserved
      INTO v_on_hand, v_reserved
      FROM public.inventory_balances b
     WHERE b.variant_id = p_variant_id
       AND b.warehouse_id = p_warehouse_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVENTORY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF (v_on_hand - v_reserved) < p_qty THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: available=%, requested=%',
            (v_on_hand - v_reserved), p_qty
            USING ERRCODE = 'P0003';
    END IF;

    UPDATE public.inventory_balances
       SET reserved = reserved + p_qty,
           updated_at = NOW()
     WHERE variant_id = p_variant_id
       AND warehouse_id = p_warehouse_id;

    v_reservation_id := public.uuidv7();

    INSERT INTO public.stock_reservations (
        id, variant_id, warehouse_id, order_id, qty, status, expires_at, created_at
    ) VALUES (
        v_reservation_id,
        p_variant_id,
        p_warehouse_id,
        p_order_id,
        p_qty,
        'ACTIVE',
        NOW() + make_interval(mins => GREATEST(1, p_ttl_minutes)),
        NOW()
    );

    INSERT INTO public.inventory_ledger (
        id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
    ) VALUES (
        public.uuidv7(),
        p_variant_id,
        p_warehouse_id,
        0,
        p_qty,
        'RESERVE',
        v_reservation_id,
        NOW()
    );

    RETURN v_reservation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_reservation_atomic(
    p_reservation_id UUID,
    p_order_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_res RECORD;
BEGIN
    SELECT id, variant_id, warehouse_id, order_id, qty, status, expires_at
      INTO v_res
      FROM public.stock_reservations
     WHERE id = p_reservation_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESERVATION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Idempotent double-commit guard
    IF v_res.status = 'COMMITTED' THEN
        RETURN TRUE;
    END IF;

    IF v_res.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'RESERVATION_NOT_ACTIVE: status=%', v_res.status USING ERRCODE = 'P0004';
    END IF;

    IF v_res.expires_at <= NOW() THEN
        RAISE EXCEPTION 'RESERVATION_EXPIRED: expires_at=%', v_res.expires_at USING ERRCODE = 'P0006';
    END IF;

    PERFORM 1
      FROM public.inventory_balances b
     WHERE b.variant_id = v_res.variant_id
       AND b.warehouse_id = v_res.warehouse_id
       FOR UPDATE;

    UPDATE public.inventory_balances
       SET on_hand = on_hand - v_res.qty,
           reserved = reserved - v_res.qty,
           updated_at = NOW()
     WHERE variant_id = v_res.variant_id
       AND warehouse_id = v_res.warehouse_id;

    UPDATE public.stock_reservations
       SET status = 'COMMITTED',
           order_id = COALESCE(p_order_id, order_id)
     WHERE id = p_reservation_id;

    INSERT INTO public.inventory_ledger (
        id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
    ) VALUES (
        public.uuidv7(),
        v_res.variant_id,
        v_res.warehouse_id,
        -v_res.qty,
        -v_res.qty,
        'ORDER_FULFILLED',
        COALESCE(p_order_id, v_res.order_id, p_reservation_id),
        NOW()
    );

    RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.pos_deduct_stock_atomic(
    p_variant_id UUID,
    p_warehouse_id UUID,
    p_qty INTEGER,
    p_order_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_is_virtual BOOLEAN;
    v_on_hand INTEGER;
    v_reserved INTEGER;
    v_already_deducted BOOLEAN;
BEGIN
    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'INVALID_QTY' USING ERRCODE = 'P0001';
    END IF;

    SELECT w.is_virtual
      INTO v_is_virtual
      FROM public.warehouses w
     WHERE w.id = p_warehouse_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_is_virtual THEN
        RAISE EXCEPTION 'VIRTUAL_WAREHOUSE_FORBIDDEN' USING ERRCODE = 'P0005';
    END IF;

    SELECT b.on_hand, b.reserved
      INTO v_on_hand, v_reserved
      FROM public.inventory_balances b
     WHERE b.variant_id = p_variant_id
       AND b.warehouse_id = p_warehouse_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVENTORY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Idempotency guard against duplicate POS deduction for the same order + SKU + warehouse
    IF p_order_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.inventory_ledger l
             WHERE l.variant_id = p_variant_id
               AND l.warehouse_id = p_warehouse_id
               AND l.ref_id = p_order_id
               AND l.reason = 'ORDER_FULFILLED'
               AND l.delta_on_hand = -p_qty
        ) INTO v_already_deducted;

        IF v_already_deducted THEN
            RETURN TRUE;
        END IF;
    END IF;

    IF (v_on_hand - v_reserved) < p_qty THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: available=%, requested=%',
            (v_on_hand - v_reserved), p_qty
            USING ERRCODE = 'P0003';
    END IF;

    UPDATE public.inventory_balances
       SET on_hand = on_hand - p_qty,
           updated_at = NOW()
     WHERE variant_id = p_variant_id
       AND warehouse_id = p_warehouse_id;

    INSERT INTO public.inventory_ledger (
        id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
    ) VALUES (
        public.uuidv7(),
        p_variant_id,
        p_warehouse_id,
        -p_qty,
        0,
        'ORDER_FULFILLED',
        p_order_id,
        NOW()
    );

    RETURN TRUE;
END;
$$;

-- Multi-SKU deadlock-safe batch reservation (sorted by variant_id, warehouse_id)
CREATE OR REPLACE FUNCTION public.reserve_stock_batch_atomic(
    p_items JSONB,
    p_order_id UUID DEFAULT NULL,
    p_ttl_minutes INTEGER DEFAULT 15
)
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_item RECORD;
    v_res_id UUID;
    v_result UUID[] := ARRAY[]::UUID[];
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'EMPTY_ITEMS' USING ERRCODE = 'P0001';
    END IF;

    FOR v_item IN
        SELECT
            (elem->>'variant_id')::UUID AS variant_id,
            (elem->>'warehouse_id')::UUID AS warehouse_id,
            SUM((elem->>'qty')::INTEGER)::INTEGER AS qty
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY 1, 2
        ORDER BY 1, 2
    LOOP
        v_res_id := public.reserve_stock_atomic(
            v_item.variant_id,
            v_item.warehouse_id,
            v_item.qty,
            p_order_id,
            p_ttl_minutes
        );
        v_result := array_append(v_result, v_res_id);
    END LOOP;

    RETURN v_result;
END;
$$;

-- Commit all ACTIVE reservations for an order in deterministic lock order
CREATE OR REPLACE FUNCTION public.commit_order_reservations_atomic(
    p_order_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_res RECORD;
    v_count INTEGER := 0;
BEGIN
    FOR v_res IN
        SELECT id
          FROM public.stock_reservations
         WHERE order_id = p_order_id
           AND status = 'ACTIVE'
         ORDER BY variant_id, warehouse_id, id
    LOOP
        PERFORM public.commit_reservation_atomic(v_res.id, p_order_id);
        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;

-- Multi-SKU deadlock-safe POS deduction
CREATE OR REPLACE FUNCTION public.pos_deduct_stock_batch_atomic(
    p_items JSONB,
    p_order_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_item RECORD;
    v_count INTEGER := 0;
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'EMPTY_ITEMS' USING ERRCODE = 'P0001';
    END IF;

    FOR v_item IN
        SELECT
            (elem->>'variant_id')::UUID AS variant_id,
            (elem->>'warehouse_id')::UUID AS warehouse_id,
            SUM((elem->>'qty')::INTEGER)::INTEGER AS qty
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY 1, 2
        ORDER BY 1, 2
    LOOP
        PERFORM public.pos_deduct_stock_atomic(
            v_item.variant_id,
            v_item.warehouse_id,
            v_item.qty,
            p_order_id
        );
        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;

-- Periodic TTL sweeper for expired ACTIVE reservations
CREATE OR REPLACE FUNCTION public.release_expired_reservations_atomic(
    p_limit INTEGER DEFAULT 500
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_res RECORD;
    v_released INTEGER := 0;
BEGIN
    FOR v_res IN
        SELECT id, variant_id, warehouse_id, qty
          FROM public.stock_reservations
         WHERE status = 'ACTIVE'
           AND expires_at <= NOW()
         ORDER BY expires_at ASC
         LIMIT GREATEST(1, p_limit)
         FOR UPDATE SKIP LOCKED
    LOOP
        PERFORM 1
          FROM public.inventory_balances b
         WHERE b.variant_id = v_res.variant_id
           AND b.warehouse_id = v_res.warehouse_id
           FOR UPDATE;

        UPDATE public.inventory_balances
           SET reserved = GREATEST(0, reserved - v_res.qty),
               updated_at = NOW()
         WHERE variant_id = v_res.variant_id
           AND warehouse_id = v_res.warehouse_id;

        UPDATE public.stock_reservations
           SET status = 'EXPIRED'
         WHERE id = v_res.id;

        INSERT INTO public.inventory_ledger (
            id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
        ) VALUES (
            public.uuidv7(),
            v_res.variant_id,
            v_res.warehouse_id,
            0,
            -v_res.qty,
            'RESERVATION_EXPIRED',
            v_res.id,
            NOW()
        );

        v_released := v_released + 1;
    END LOOP;

    RETURN v_released;
END;
$$;

-- ============================================================================
-- 4. E2E Phase 2 Schema Extensions (Vouchers, Orders, Payments, RMA, Transfers, Auth)
-- ============================================================================
ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS usage_limit INT CHECK (usage_limit IS NULL OR usage_limit > 0),
    ADD COLUMN IF NOT EXISTS used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    ADD COLUMN IF NOT EXISTS per_user_limit INT NOT NULL DEFAULT 1 CHECK (per_user_limit > 0),
    ADD COLUMN IF NOT EXISTS max_discount_vnd BIGINT CHECK (max_discount_vnd IS NULL OR max_discount_vnd >= 0);

CREATE TABLE IF NOT EXISTS public.voucher_redemptions (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    voucher_id UUID NOT NULL REFERENCES public.vouchers(id),
    user_id UUID REFERENCES public.users(id),
    order_id UUID NOT NULL REFERENCES public.orders(id),
    discount_vnd BIGINT NOT NULL CHECK (discount_vnd >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (voucher_id, order_id)
);

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS voucher_id UUID REFERENCES public.vouchers(id),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
    ADD COLUMN IF NOT EXISTS shipping_carrier TEXT,
    ADD COLUMN IF NOT EXISTS tracking_code TEXT;

CREATE OR REPLACE FUNCTION public.redeem_voucher_atomic(
    p_voucher_code TEXT,
    p_user_id UUID,
    p_order_id UUID,
    p_subtotal_vnd BIGINT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_voucher RECORD;
    v_existing_discount BIGINT;
    v_user_uses INTEGER;
    v_discount BIGINT;
BEGIN
    SELECT id, discount_type, discount_value, min_order_vnd, start_at, end_at,
           is_active, usage_limit, used_count, per_user_limit, max_discount_vnd
      INTO v_voucher
      FROM public.vouchers
     WHERE code = p_voucher_code
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'VOUCHER_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Idempotent re-entry for the same (voucher_id, order_id)
    SELECT discount_vnd
      INTO v_existing_discount
      FROM public.voucher_redemptions
     WHERE voucher_id = v_voucher.id
       AND order_id = p_order_id;

    IF FOUND THEN
        RETURN v_existing_discount;
    END IF;

    IF NOT v_voucher.is_active OR NOW() < v_voucher.start_at OR NOW() > v_voucher.end_at THEN
        RAISE EXCEPTION 'VOUCHER_INACTIVE_OR_EXPIRED' USING ERRCODE = 'P0004';
    END IF;

    IF p_subtotal_vnd < v_voucher.min_order_vnd THEN
        RAISE EXCEPTION 'VOUCHER_MIN_ORDER_NOT_MET' USING ERRCODE = 'P0007';
    END IF;

    IF v_voucher.usage_limit IS NOT NULL AND v_voucher.used_count >= v_voucher.usage_limit THEN
        RAISE EXCEPTION 'VOUCHER_USAGE_LIMIT_REACHED' USING ERRCODE = 'P0008';
    END IF;

    IF p_user_id IS NOT NULL THEN
        SELECT count(*)
          INTO v_user_uses
          FROM public.voucher_redemptions
         WHERE voucher_id = v_voucher.id
           AND user_id = p_user_id;

        IF v_user_uses >= v_voucher.per_user_limit THEN
            RAISE EXCEPTION 'VOUCHER_PER_USER_LIMIT_REACHED' USING ERRCODE = 'P0008';
        END IF;
    END IF;

    IF v_voucher.discount_type = 'PERCENT' THEN
        v_discount := (p_subtotal_vnd * v_voucher.discount_value) / 100;
    ELSE
        v_discount := v_voucher.discount_value;
    END IF;

    IF v_voucher.max_discount_vnd IS NOT NULL THEN
        v_discount := LEAST(v_discount, v_voucher.max_discount_vnd);
    END IF;
    v_discount := LEAST(GREATEST(v_discount, 0), p_subtotal_vnd);

    UPDATE public.vouchers
       SET used_count = used_count + 1
     WHERE id = v_voucher.id;

    INSERT INTO public.voucher_redemptions (voucher_id, user_id, order_id, discount_vnd, created_at)
    VALUES (v_voucher.id, p_user_id, p_order_id, v_discount, NOW());

    RETURN v_discount;
END;
$$;

ALTER TABLE public.payment_attempts
    ADD COLUMN IF NOT EXISTS provider_tx_id TEXT,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_ledger_attempt_capture
    ON public.payment_ledger (attempt_id, entry_type)
    WHERE entry_type = 'CAPTURE' AND attempt_id IS NOT NULL;

ALTER TABLE public.returns_exchanges
    ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'RETURN',
    ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS return_tracking_code TEXT,
    ADD COLUMN IF NOT EXISTS exchange_tracking_code TEXT;

CREATE TABLE IF NOT EXISTS public.return_exchange_items (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    return_exchange_id UUID NOT NULL REFERENCES public.returns_exchanges(id) ON DELETE CASCADE,
    order_item_id UUID REFERENCES public.order_items(id),
    variant_id UUID NOT NULL REFERENCES public.product_variants(id),
    qty INT NOT NULL CHECK (qty > 0),
    condition TEXT NOT NULL DEFAULT 'NEW' CHECK (condition IN ('NEW', 'OPENED', 'DEFECTIVE')),
    refund_vnd BIGINT NOT NULL DEFAULT 0 CHECK (refund_vnd >= 0),
    exchange_variant_id UUID REFERENCES public.product_variants(id)
);

ALTER TABLE public.stock_transfers
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.stock_transfer_items (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    transfer_id UUID NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
    variant_id UUID NOT NULL REFERENCES public.product_variants(id),
    qty_requested INT NOT NULL CHECK (qty_requested > 0),
    qty_shipped INT NOT NULL DEFAULT 0 CHECK (qty_shipped >= 0),
    qty_received INT NOT NULL DEFAULT 0 CHECK (qty_received >= 0)
);

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_lower_email
    ON public.users (lower(email));

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    user_agent TEXT,
    ip_hmac TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. AI Serving & Governance (product_images halfvec, anomaly_alerts, ai_insights)
-- ============================================================================
DROP INDEX IF EXISTS public.idx_products_embedding_hnsw;
DROP INDEX IF EXISTS public.idx_products_embedding_half_hnsw;

ALTER TABLE public.product_images
    ADD COLUMN IF NOT EXISTS embedding_half extensions.halfvec(768);

CREATE INDEX IF NOT EXISTS idx_product_images_embedding_half_hnsw
    ON public.product_images
    USING hnsw (embedding_half extensions.halfvec_cosine_ops)
    WHERE embedding_half IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.anomaly_alerts (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    warehouse_id UUID REFERENCES public.warehouses(id),
    anomaly_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    score DOUBLE PRECISION NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONFIRMED', 'FALSE_POSITIVE')),
    model_version TEXT NOT NULL DEFAULT 'v1',
    scored_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    explanation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    reviewed_by UUID REFERENCES public.users(id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_insights
    ADD COLUMN IF NOT EXISTS model_version TEXT NOT NULL DEFAULT 'v1',
    ADD COLUMN IF NOT EXISTS scored_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS explanation_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================================
-- 6. Phase 2 Performance Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_variant_wh_created
    ON public.inventory_ledger (variant_id, warehouse_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_variant_id
    ON public.order_items (variant_id);
CREATE INDEX IF NOT EXISTS idx_returns_exchanges_order_id
    ON public.returns_exchanges (order_id);
CREATE INDEX IF NOT EXISTS idx_consent_logs_user_created
    ON public.consent_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_reservations_active_expires
    ON public.stock_reservations (expires_at)
    WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_stock_reservations_order_id
    ON public.stock_reservations (order_id)
    WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_carts_user_id
    ON public.carts (user_id)
    WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_carts_session_token
    ON public.carts (session_token)
    WHERE session_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_warehouse_created
    ON public.orders (warehouse_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
    ON public.refresh_tokens (user_id)
    WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_anomaly_alerts_status_severity
    ON public.anomaly_alerts (status, severity, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_insights_latest_type_target
    ON public.ai_insights (insight_type, target_id)
    WHERE is_latest = TRUE;
CREATE INDEX IF NOT EXISTS idx_products_name_trgm
    ON public.products
    USING gin (name extensions.gin_trgm_ops);

-- ============================================================================
-- 7. Data Integrity CHECK Constraints
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_status') THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_status
            CHECK (status IN (
                'DRAFT', 'PENDING_PAYMENT', 'CONFIRMED', 'PACKING',
                'READY_FOR_PICKUP', 'SHIPPING', 'DELIVERED', 'COMPLETED',
                'CANCELLED', 'RETURN_REQUESTED', 'RETURNED'
            ));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_payment_status') THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_payment_status
            CHECK (payment_status IN (
                'UNPAID', 'UNPAID_COD', 'PARTIALLY_PAID', 'PAID',
                'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED'
            ));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_money_equation') THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_money_equation
            CHECK (total_vnd = subtotal_vnd - discount_amount + shipping_fee_vnd);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_product_variants_price_order') THEN
        ALTER TABLE public.product_variants
            ADD CONSTRAINT chk_product_variants_price_order
            CHECK (unit_cost > 0 AND unit_cost <= sale_price AND sale_price <= list_price);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_vouchers_discount_type') THEN
        ALTER TABLE public.vouchers
            ADD CONSTRAINT chk_vouchers_discount_type
            CHECK (discount_type IN ('FIXED', 'PERCENT'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_returns_exchanges_type') THEN
        ALTER TABLE public.returns_exchanges
            ADD CONSTRAINT chk_returns_exchanges_type
            CHECK (type IN ('RETURN', 'EXCHANGE'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_returns_exchanges_status') THEN
        ALTER TABLE public.returns_exchanges
            ADD CONSTRAINT chk_returns_exchanges_status
            CHECK (status IN (
                'REQUESTED', 'APPROVED', 'IN_TRANSIT', 'RECEIVED',
                'COMPLETED', 'REJECTED', 'CANCELLED'
            ));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stock_transfers_diff_wh') THEN
        ALTER TABLE public.stock_transfers
            ADD CONSTRAINT chk_stock_transfers_diff_wh
            CHECK (from_warehouse_id <> to_warehouse_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stock_transfers_status') THEN
        ALTER TABLE public.stock_transfers
            ADD CONSTRAINT chk_stock_transfers_status
            CHECK (status IN ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'PARTIAL', 'CANCELLED'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_payment_attempts_status') THEN
        ALTER TABLE public.payment_attempts
            ADD CONSTRAINT chk_payment_attempts_status
            CHECK (status IN (
                'INITIATED', 'PENDING', 'SUCCEEDED', 'FAILED',
                'EXPIRED', 'CANCELLED', 'REFUNDED'
            ));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_role') THEN
        ALTER TABLE public.users
            ADD CONSTRAINT chk_users_role
            CHECK (role IN ('CUSTOMER', 'POS_STAFF', 'STORE_MANAGER', 'SUPER_ADMIN'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_staff_branch') THEN
        ALTER TABLE public.users
            ADD CONSTRAINT chk_users_staff_branch
            CHECK (role NOT IN ('POS_STAFF', 'STORE_MANAGER') OR branch_id IS NOT NULL);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_channel') THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_channel
            CHECK (channel IN ('WEB', 'POS', 'SHOPEE', 'TIKTOK'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_fulfillment_method') THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_fulfillment_method
            CHECK (fulfillment_method IN ('DELIVERY', 'BOPIS', 'POS_TAKEAWAY'));
    END IF;
END;
$$;

-- ============================================================================
-- 8. BI Materialized Views — Refund-Adjusted for PARTIALLY_REFUNDED Orders
-- ============================================================================
DROP MATERIALIZED VIEW IF EXISTS public.mv_daily_channel_revenue;
CREATE MATERIALIZED VIEW public.mv_daily_channel_revenue AS
WITH refunds AS (
    SELECT order_id, COALESCE(SUM(refund_vnd), 0)::bigint AS refund_vnd
    FROM public.returns_exchanges
    WHERE status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
    GROUP BY order_id
)
SELECT
    date_trunc('day', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS revenue_date,
    o.channel,
    count(*)::bigint AS order_count,
    coalesce(sum(o.subtotal_vnd), 0)::bigint AS gross_subtotal_vnd,
    coalesce(sum(o.discount_amount), 0)::bigint AS discount_total_vnd,
    coalesce(sum(GREATEST(0, o.total_vnd - COALESCE(r.refund_vnd, 0))), 0)::bigint AS gross_revenue_vnd
FROM public.orders o
LEFT JOIN refunds r ON r.order_id = o.id
WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_daily_rev_pk
    ON public.mv_daily_channel_revenue (revenue_date, channel);

DROP MATERIALIZED VIEW IF EXISTS public.mv_sku_velocity_7d;
CREATE MATERIALIZED VIEW public.mv_sku_velocity_7d AS
WITH refunds AS (
    SELECT order_id, COALESCE(SUM(refund_vnd), 0)::bigint AS refund_vnd
    FROM public.returns_exchanges
    WHERE status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
    GROUP BY order_id
),
order_totals AS (
    SELECT
        oi.order_id,
        GREATEST(1, SUM(oi.qty * oi.unit_price - oi.voucher_discount_allocated))::numeric AS order_net_vnd
    FROM public.order_items oi
    GROUP BY oi.order_id
)
SELECT
    oi.variant_id,
    o.warehouse_id,
    coalesce(sum(oi.qty), 0)::bigint AS units_sold_7d,
    coalesce(sum(
        GREATEST(
            0,
            (oi.qty * oi.unit_price - oi.voucher_discount_allocated)
            - ROUND(
                COALESCE(r.refund_vnd, 0)
                * ((oi.qty * oi.unit_price - oi.voucher_discount_allocated)::numeric / ot.order_net_vnd)
            )::bigint
        )
    ), 0)::bigint AS net_sales_7d_vnd
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
JOIN order_totals ot ON ot.order_id = o.id
LEFT JOIN refunds r ON r.order_id = o.id
WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
  AND o.created_at >= (SELECT max(refreshed_until_date) - interval '7 days' FROM public.bi_refresh_state)
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_sku_velocity_7d
    ON public.mv_sku_velocity_7d (variant_id, warehouse_id);

DROP MATERIALIZED VIEW IF EXISTS public.mv_branch_margin_daily;
CREATE MATERIALIZED VIEW public.mv_branch_margin_daily AS
WITH refunds AS (
    SELECT order_id, COALESCE(SUM(refund_vnd), 0)::bigint AS refund_vnd
    FROM public.returns_exchanges
    WHERE status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
    GROUP BY order_id
),
order_totals AS (
    SELECT
        oi.order_id,
        GREATEST(1, SUM(oi.qty * oi.unit_price - oi.voucher_discount_allocated))::numeric AS order_net_vnd
    FROM public.order_items oi
    GROUP BY oi.order_id
)
SELECT
    date_trunc('day', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS order_date,
    o.warehouse_id,
    coalesce(sum(
        GREATEST(
            0,
            (oi.qty * oi.unit_price - oi.voucher_discount_allocated)
            - ROUND(
                COALESCE(r.refund_vnd, 0)
                * ((oi.qty * oi.unit_price - oi.voucher_discount_allocated)::numeric / ot.order_net_vnd)
            )::bigint
        )
    ), 0)::bigint AS net_revenue_vnd,
    coalesce(sum(oi.qty * oi.unit_cost), 0)::bigint AS cogs_vnd
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
JOIN order_totals ot ON ot.order_id = o.id
LEFT JOIN refunds r ON r.order_id = o.id
WHERE o.status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_branch_margin_daily
    ON public.mv_branch_margin_daily (order_date, warehouse_id);

DROP MATERIALIZED VIEW IF EXISTS public.mv_marketplace_payout_daily;
CREATE MATERIALIZED VIEW public.mv_marketplace_payout_daily AS
WITH refunds AS (
    SELECT order_id, COALESCE(SUM(refund_vnd), 0)::bigint AS refund_vnd
    FROM public.returns_exchanges
    WHERE status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
    GROUP BY order_id
)
SELECT
    date_trunc('day', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS order_date,
    o.channel,
    coalesce(sum(GREATEST(0, o.total_vnd - COALESCE(r.refund_vnd, 0))), 0)::bigint AS gross_vnd,
    coalesce(sum(o.platform_fee_vnd), 0)::bigint AS fee_vnd,
    coalesce(sum(o.platform_tax_withheld_vnd), 0)::bigint AS tax_withheld_vnd,
    coalesce(sum(
        GREATEST(0, o.total_vnd - COALESCE(r.refund_vnd, 0))
        - o.platform_fee_vnd
        - o.platform_tax_withheld_vnd
    ), 0)::bigint AS net_payout_vnd
FROM public.orders o
LEFT JOIN refunds r ON r.order_id = o.id
WHERE o.channel IN ('SHOPEE', 'TIKTOK')
  AND o.status NOT IN ('CANCELLED', 'RETURNED')
GROUP BY 1, 2
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_marketplace_payout_daily
    ON public.mv_marketplace_payout_daily (order_date, channel);

DROP MATERIALIZED VIEW IF EXISTS public.mv_customer_cohort_monthly;
CREATE MATERIALIZED VIEW public.mv_customer_cohort_monthly AS
WITH refunds AS (
    SELECT order_id, COALESCE(SUM(refund_vnd), 0)::bigint AS refund_vnd
    FROM public.returns_exchanges
    WHERE status IN ('APPROVED', 'RECEIVED', 'COMPLETED')
    GROUP BY order_id
)
SELECT
    date_trunc('month', first_order_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS cohort_month,
    count(*)::bigint AS customer_count,
    coalesce(sum(lifetime_vnd), 0)::bigint AS cohort_ltv_vnd
FROM (
    SELECT
        o.user_id,
        min(o.created_at) AS first_order_at,
        sum(GREATEST(0, o.total_vnd - COALESCE(r.refund_vnd, 0))) AS lifetime_vnd
    FROM public.orders o
    LEFT JOIN refunds r ON r.order_id = o.id
    WHERE o.user_id IS NOT NULL
      AND o.status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY o.user_id
) t
GROUP BY 1
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mv_customer_cohort_monthly
    ON public.mv_customer_cohort_monthly (cohort_month);

CREATE OR REPLACE VIEW public.v_inventory_quarantine_summary
WITH (security_invoker = true) AS
SELECT
    b.warehouse_id,
    w.code AS warehouse_code,
    w.name AS warehouse_name,
    count(*)::bigint AS total_skus,
    coalesce(sum(b.on_hand), 0)::bigint AS total_units,
    coalesce(sum(b.on_hand * v.unit_cost), 0)::bigint AS quarantine_value_vnd
FROM public.inventory_balances b
JOIN public.warehouses w ON w.id = b.warehouse_id
JOIN public.product_variants v ON v.id = b.variant_id
WHERE w.is_virtual = TRUE
GROUP BY 1, 2, 3;

REVOKE ALL ON public.v_inventory_quarantine_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_inventory_quarantine_summary TO service_role;

-- ============================================================================
-- 9. Security, Audit Immutability, PDPL Law 91/2025 & Password Lock
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prevent_audit_events_truncate()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF current_setting('app.allow_audit_truncate', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'public.audit_events cannot be truncated outside authorized pipeline resets';
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_no_truncate ON public.audit_events;
CREATE TRIGGER trg_audit_events_no_truncate
    BEFORE TRUNCATE ON public.audit_events
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.prevent_audit_events_truncate();

REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_events FROM PUBLIC, anon, authenticated, service_role;

-- Upgraded Law BVDLCN 91/2025 anonymization RPC
CREATE OR REPLACE FUNCTION public.anonymize_user_account(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_anon_tag TEXT := encode(extensions.digest(p_user_id::text || clock_timestamp()::text, 'sha256'), 'hex');
    v_prev_hash TEXT;
    v_payload_json TEXT;
    v_event_hash TEXT;
    v_updated INTEGER;
BEGIN
    UPDATE public.users
    SET email = 'anon_' || left(v_anon_tag, 16) || '@anonymized.koma.local',
        full_name = 'Người dùng đã ẩn danh',
        phone_hmac = 'ANON_' || left(v_anon_tag, 32),
        password_hash = '!ANONYMIZED_LOCKED',
        token_version = token_version + 1,
        is_anonymized = TRUE,
        anonymized_at = NOW()
    WHERE id = p_user_id AND is_anonymized = FALSE;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 0 THEN
        RETURN;
    END IF;

    UPDATE public.refresh_tokens
    SET revoked_at = NOW()
    WHERE user_id = p_user_id AND revoked_at IS NULL;

    DELETE FROM public.carts WHERE user_id = p_user_id;

    UPDATE public.user_events
    SET user_id = NULL,
        ip_hmac = NULL
    WHERE user_id = p_user_id;

    UPDATE public.orders
    SET shipping_recipient = 'Đã ẩn danh',
        shipping_address = 'Đã ẩn danh theo Luật BVDLCN 91/2025',
        ip_hmac = NULL,
        updated_at = NOW()
    WHERE user_id = p_user_id;

    SELECT COALESCE(
        (SELECT event_hash FROM public.audit_events ORDER BY created_at DESC, id DESC LIMIT 1),
        repeat('0', 64)
    ) INTO v_prev_hash;

    -- Exact canonical JSON matching Python json.dumps(..., sort_keys=True, ensure_ascii=False)
    v_payload_json := format(
        '{"anon_tag_prefix": "%s", "law": "91/2025/QH15"}',
        left(v_anon_tag, 8)
    );

    v_event_hash := encode(
        extensions.digest(
            v_prev_hash || '|' || p_user_id::text || '|USER_ANONYMIZED_PDPL_91_2025|user|'
            || p_user_id::text || '|' || v_payload_json,
            'sha256'
        ),
        'hex'
    );

    INSERT INTO public.audit_events (
        id, actor_id, action, entity_type, entity_id, payload, prev_hash, event_hash, created_at
    ) VALUES (
        public.uuidv7(),
        p_user_id,
        'USER_ANONYMIZED_PDPL_91_2025',
        'user',
        p_user_id,
        v_payload_json::jsonb,
        v_prev_hash,
        v_event_hash,
        NOW()
    );
END;
$$;

-- Lock placeholder seed passwords so non-Argon2id or demo placeholder hashes can never authenticate
UPDATE public.users
SET password_hash = '!SEED_LOCKED_REQUIRE_RESET'
WHERE (password_hash NOT LIKE '$argon2%' AND password_hash NOT LIKE '!%')
   OR password_hash LIKE '%Placeholder%';

-- ============================================================================
-- 10. RLS & Least-Privilege Grants Across All Tables & New RPCs
-- ============================================================================
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.audit_events FROM service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA ml_eval FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ml_eval TO service_role;

DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT schemaname, tablename
        FROM pg_tables
        WHERE schemaname IN ('public', 'ml_eval')
    LOOP
        EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', r.schemaname, r.tablename);
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INTEGER, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INTEGER, UUID, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.commit_reservation_atomic(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_reservation_atomic(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.pos_deduct_stock_atomic(UUID, UUID, INTEGER, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_deduct_stock_atomic(UUID, UUID, INTEGER, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.reserve_stock_batch_atomic(JSONB, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_stock_batch_atomic(JSONB, UUID, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.commit_order_reservations_atomic(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_order_reservations_atomic(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.pos_deduct_stock_batch_atomic(JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_deduct_stock_batch_atomic(JSONB, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.release_expired_reservations_atomic(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_reservations_atomic(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.redeem_voucher_atomic(TEXT, UUID, UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_voucher_atomic(TEXT, UUID, UUID, BIGINT) TO service_role;

REVOKE ALL ON FUNCTION public.anonymize_user_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anonymize_user_account(UUID) TO service_role;

-- ============================================================================
-- 11. pg_cron Schedules (Reservation TTL Sweeper + AI Insights 30d TTL)
-- ============================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname IN ('koma_release_expired_reservations_5m', 'koma_ttl_ai_insights_30d');

        PERFORM cron.schedule(
            'koma_release_expired_reservations_5m',
            '*/5 * * * *',
            $cmd$SELECT public.release_expired_reservations_atomic(500);$cmd$
        );

        PERFORM cron.schedule(
            'koma_ttl_ai_insights_30d',
            '45 3 * * *',
            $cmd$DELETE FROM public.ai_insights WHERE is_latest = FALSE AND created_at < now() - interval '30 days';$cmd$
        );
    END IF;
END;
$$;

-- ============================================================================
-- 12. Populate All 6 Materialized Views Immediately
-- ============================================================================
REFRESH MATERIALIZED VIEW public.mv_daily_channel_revenue;
REFRESH MATERIALIZED VIEW public.mv_sku_velocity_7d;
REFRESH MATERIALIZED VIEW public.mv_branch_margin_daily;
REFRESH MATERIALIZED VIEW public.mv_marketplace_payout_daily;
REFRESH MATERIALIZED VIEW public.mv_inventory_health_daily;
REFRESH MATERIALIZED VIEW public.mv_customer_cohort_monthly;

COMMIT;
