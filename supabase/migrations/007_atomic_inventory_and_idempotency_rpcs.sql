-- Migration 007: Atomic inventory locking & double-entry ledger RPCs (Phase 2 readiness)
-- Prevents overselling under concurrent checkout / BOPIS / POS requests via SELECT ... FOR UPDATE.

BEGIN;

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
    v_on_hand INTEGER;
    v_reserved INTEGER;
    v_reservation_id UUID;
BEGIN
    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'INVALID_QTY' USING ERRCODE = 'P0001';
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
    SELECT id, variant_id, warehouse_id, order_id, qty, status
      INTO v_res
      FROM public.stock_reservations
     WHERE id = p_reservation_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESERVATION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_res.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'RESERVATION_NOT_ACTIVE: status=%', v_res.status USING ERRCODE = 'P0004';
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

CREATE OR REPLACE FUNCTION public.release_reservation_atomic(
    p_reservation_id UUID,
    p_reason TEXT DEFAULT 'RESERVATION_RELEASED'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_res RECORD;
BEGIN
    SELECT id, variant_id, warehouse_id, qty, status
      INTO v_res
      FROM public.stock_reservations
     WHERE id = p_reservation_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESERVATION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_res.status <> 'ACTIVE' THEN
        RETURN FALSE;
    END IF;

    PERFORM 1
      FROM public.inventory_balances b
     WHERE b.variant_id = v_res.variant_id
       AND b.warehouse_id = v_res.warehouse_id
       FOR UPDATE;

    UPDATE public.inventory_balances
       SET reserved = reserved - v_res.qty,
           updated_at = NOW()
     WHERE variant_id = v_res.variant_id
       AND warehouse_id = v_res.warehouse_id;

    UPDATE public.stock_reservations
       SET status = 'RELEASED'
     WHERE id = p_reservation_id;

    INSERT INTO public.inventory_ledger (
        id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
    ) VALUES (
        public.uuidv7(),
        v_res.variant_id,
        v_res.warehouse_id,
        0,
        -v_res.qty,
        COALESCE(NULLIF(p_reason, ''), 'RESERVATION_RELEASED'),
        p_reservation_id,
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
    v_on_hand INTEGER;
    v_reserved INTEGER;
BEGIN
    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'INVALID_QTY' USING ERRCODE = 'P0001';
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

REVOKE ALL ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INTEGER, UUID, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INTEGER, UUID, INTEGER)
    TO service_role;

REVOKE ALL ON FUNCTION public.commit_reservation_atomic(UUID, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_reservation_atomic(UUID, UUID)
    TO service_role;

REVOKE ALL ON FUNCTION public.release_reservation_atomic(UUID, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_reservation_atomic(UUID, TEXT)
    TO service_role;

REVOKE ALL ON FUNCTION public.pos_deduct_stock_atomic(UUID, UUID, INTEGER, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_deduct_stock_atomic(UUID, UUID, INTEGER, UUID)
    TO service_role;

COMMIT;
