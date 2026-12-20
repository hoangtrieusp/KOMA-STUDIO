-- ============================================================================
-- Migration 013: Inventory Transfers & Adjustments Flows (Schema + Atomic RPCs)
-- ============================================================================
-- Supports /api/v1/inventory endpoints:
--   - GET  /balances
--   - POST /transfers
--   - POST /transfers/{id}/dispatch   -> public.dispatch_stock_transfer_atomic
--   - POST /transfers/{id}/receive    -> public.receive_stock_transfer_atomic
--   - POST /adjustments               -> public.adjust_inventory_atomic
--
-- Guarantees:
--   1. Double-entry inventory_ledger on every stock movement (zero silent drift).
--   2. Virtual warehouse routing via IN-TRANSIT and <WAREHOUSE_CODE>-QUARANTINE.
--   3. Deterministic (variant_id, warehouse_id) FOR UPDATE lock order (deadlock-free).
--   4. Strict available = (on_hand - reserved) >= 0 guard (ERRCODE P0003).
--   5. RLS enabled (deny-all default) + service_role-only EXECUTE on SECURITY DEFINER RPCs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Harden stock_transfers, stock_transfer_items, transfer_discrepancies
-- ----------------------------------------------------------------------------
ALTER TABLE public.stock_transfers
    ADD COLUMN IF NOT EXISTS transfer_code TEXT,
    ADD COLUMN IF NOT EXISTS dispatched_by UUID REFERENCES public.users(id),
    ADD COLUMN IF NOT EXISTS received_by UUID REFERENCES public.users(id),
    ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_stock_transfers_created_by'
    ) THEN
        ALTER TABLE public.stock_transfers
            ADD CONSTRAINT fk_stock_transfers_created_by
            FOREIGN KEY (created_by) REFERENCES public.users(id);
    END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_transfers_code
    ON public.stock_transfers (transfer_code)
    WHERE transfer_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_transfers_idempotency_key
    ON public.stock_transfers (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stock_transfers_status_created
    ON public.stock_transfers (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_from_wh_created
    ON public.stock_transfers (from_warehouse_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_to_wh_created
    ON public.stock_transfers (to_warehouse_id, created_at DESC);

ALTER TABLE public.stock_transfer_items
    ADD COLUMN IF NOT EXISTS qty_damaged INT NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_stock_transfer_items_qty_damaged'
    ) THEN
        ALTER TABLE public.stock_transfer_items
            ADD CONSTRAINT chk_stock_transfer_items_qty_damaged
            CHECK (qty_damaged >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_stock_transfer_items_transfer_variant'
    ) THEN
        ALTER TABLE public.stock_transfer_items
            ADD CONSTRAINT uq_stock_transfer_items_transfer_variant
            UNIQUE (transfer_id, variant_id);
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_stock_transfer_items_transfer_id
    ON public.stock_transfer_items (transfer_id);

CREATE INDEX IF NOT EXISTS idx_stock_transfer_items_variant_id
    ON public.stock_transfer_items (variant_id);

CREATE INDEX IF NOT EXISTS idx_transfer_discrepancies_transfer_id
    ON public.transfer_discrepancies (transfer_id);

CREATE INDEX IF NOT EXISTS idx_transfer_discrepancies_variant_id
    ON public.transfer_discrepancies (variant_id);

-- ----------------------------------------------------------------------------
-- 2. Create public.inventory_adjustments (with RLS + idempotency + indexes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_adjustments (
    id UUID PRIMARY KEY DEFAULT public.uuidv7(),
    warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
    variant_id UUID NOT NULL REFERENCES public.product_variants(id),
    delta_qty INT NOT NULL CHECK (delta_qty <> 0),
    reason_code TEXT NOT NULL CHECK (
        reason_code IN (
            'CYCLE_COUNT',
            'DAMAGE_QUARANTINE',
            'QUARANTINE_RELEASE',
            'QUARANTINE_WRITE_OFF',
            'SHRINKAGE',
            'FOUND_STOCK',
            'CORRECTION'
        )
    ),
    note TEXT NOT NULL DEFAULT '',
    route_to_quarantine BOOLEAN NOT NULL DEFAULT FALSE,
    quarantine_warehouse_id UUID REFERENCES public.warehouses(id),
    actor_id UUID REFERENCES public.users(id),
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.inventory_adjustments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.inventory_adjustments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.inventory_adjustments TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_adjustments_idempotency_key
    ON public.inventory_adjustments (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_wh_created
    ON public.inventory_adjustments (warehouse_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_variant_created
    ON public.inventory_adjustments (variant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_actor_id
    ON public.inventory_adjustments (actor_id)
    WHERE actor_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. RPC: dispatch_stock_transfer_atomic (DRAFT -> IN_TRANSIT via IN-TRANSIT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_stock_transfer_atomic(
    p_transfer_id UUID,
    p_actor_id UUID,
    p_items JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transfer RECORD;
    v_from_wh RECORD;
    v_to_wh RECORD;
    v_in_transit_wh_id UUID;
    v_item RECORD;
    v_ship_qty INTEGER;
    v_on_hand INTEGER;
    v_reserved INTEGER;
    v_total_shipped INTEGER := 0;
    v_item_count INTEGER := 0;
    v_first_wh UUID;
    v_second_wh UUID;
BEGIN
    SELECT id, from_warehouse_id, to_warehouse_id, status
      INTO v_transfer
      FROM public.stock_transfers
     WHERE id = p_transfer_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSFER_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_transfer.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'TRANSFER_INVALID_STATUS: expected=DRAFT, actual=%', v_transfer.status
            USING ERRCODE = 'P0004';
    END IF;

    SELECT id, code, is_virtual INTO v_from_wh
      FROM public.warehouses WHERE id = v_transfer.from_warehouse_id;
    SELECT id, code, is_virtual INTO v_to_wh
      FROM public.warehouses WHERE id = v_transfer.to_warehouse_id;

    IF v_from_wh.is_virtual OR v_to_wh.is_virtual THEN
        RAISE EXCEPTION 'TRANSFER_REQUIRES_PHYSICAL_WAREHOUSES' USING ERRCODE = 'P0001';
    END IF;

    SELECT id INTO v_in_transit_wh_id
      FROM public.warehouses
     WHERE code = 'IN-TRANSIT' AND is_virtual = TRUE;

    IF v_in_transit_wh_id IS NULL THEN
        RAISE EXCEPTION 'IN_TRANSIT_WAREHOUSE_MISSING' USING ERRCODE = 'P0002';
    END IF;

    -- Validate any override items exist in this transfer
    IF p_items IS NOT NULL THEN
        IF jsonb_typeof(p_items) <> 'array' THEN
            RAISE EXCEPTION 'INVALID_ITEMS_PAYLOAD' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (
            SELECT 1
              FROM jsonb_to_recordset(p_items) AS x(variant_id UUID, qty_shipped INTEGER)
             WHERE x.variant_id IS NULL
                OR NOT EXISTS (
                    SELECT 1 FROM public.stock_transfer_items sti
                     WHERE sti.transfer_id = p_transfer_id
                       AND sti.variant_id = x.variant_id
                )
        ) THEN
            RAISE EXCEPTION 'TRANSFER_ITEM_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    -- Deterministic lock ordering by variant_id, then warehouse_id
    FOR v_item IN
        SELECT sti.id, sti.variant_id, sti.qty_requested
          FROM public.stock_transfer_items sti
         WHERE sti.transfer_id = p_transfer_id
         ORDER BY sti.variant_id
         FOR UPDATE
    LOOP
        v_item_count := v_item_count + 1;

        IF p_items IS NOT NULL THEN
            SELECT x.qty_shipped
              INTO v_ship_qty
              FROM jsonb_to_recordset(p_items) AS x(variant_id UUID, qty_shipped INTEGER)
             WHERE x.variant_id = v_item.variant_id
             LIMIT 1;
            v_ship_qty := COALESCE(v_ship_qty, v_item.qty_requested);
        ELSE
            v_ship_qty := v_item.qty_requested;
        END IF;

        IF v_ship_qty IS NULL OR v_ship_qty <= 0 OR v_ship_qty > v_item.qty_requested THEN
            RAISE EXCEPTION 'INVALID_SHIP_QTY: variant=%, ship=%, requested=%',
                v_item.variant_id, v_ship_qty, v_item.qty_requested
                USING ERRCODE = 'P0001';
        END IF;

        -- Ensure IN-TRANSIT balance row exists before deterministic locking
        INSERT INTO public.inventory_balances (variant_id, warehouse_id, on_hand, reserved, updated_at)
        VALUES (v_item.variant_id, v_in_transit_wh_id, 0, 0, NOW())
        ON CONFLICT (variant_id, warehouse_id) DO NOTHING;

        -- Lock both warehouse rows in deterministic UUID order
        IF v_transfer.from_warehouse_id < v_in_transit_wh_id THEN
            v_first_wh := v_transfer.from_warehouse_id;
            v_second_wh := v_in_transit_wh_id;
        ELSE
            v_first_wh := v_in_transit_wh_id;
            v_second_wh := v_transfer.from_warehouse_id;
        END IF;

        PERFORM 1 FROM public.inventory_balances
         WHERE variant_id = v_item.variant_id AND warehouse_id = v_first_wh
           FOR UPDATE;
        PERFORM 1 FROM public.inventory_balances
         WHERE variant_id = v_item.variant_id AND warehouse_id = v_second_wh
           FOR UPDATE;

        SELECT on_hand, reserved
          INTO v_on_hand, v_reserved
          FROM public.inventory_balances
         WHERE variant_id = v_item.variant_id
           AND warehouse_id = v_transfer.from_warehouse_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'INVENTORY_NOT_FOUND: variant=%, warehouse=%',
                v_item.variant_id, v_transfer.from_warehouse_id
                USING ERRCODE = 'P0002';
        END IF;

        IF (v_on_hand - v_reserved) < v_ship_qty THEN
            RAISE EXCEPTION 'INSUFFICIENT_STOCK: variant=%, available=%, requested=%',
                v_item.variant_id, (v_on_hand - v_reserved), v_ship_qty
                USING ERRCODE = 'P0003';
        END IF;

        UPDATE public.inventory_balances
           SET on_hand = on_hand - v_ship_qty,
               updated_at = NOW()
         WHERE variant_id = v_item.variant_id
           AND warehouse_id = v_transfer.from_warehouse_id;

        UPDATE public.inventory_balances
           SET on_hand = on_hand + v_ship_qty,
               updated_at = NOW()
         WHERE variant_id = v_item.variant_id
           AND warehouse_id = v_in_transit_wh_id;

        INSERT INTO public.inventory_ledger (
            id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
        ) VALUES
            (public.uuidv7(), v_item.variant_id, v_transfer.from_warehouse_id, -v_ship_qty, 0, 'TRANSFER_OUT', p_transfer_id, NOW()),
            (public.uuidv7(), v_item.variant_id, v_in_transit_wh_id, v_ship_qty, 0, 'TRANSFER_IN_TRANSIT', p_transfer_id, NOW());

        UPDATE public.stock_transfer_items
           SET qty_shipped = v_ship_qty
         WHERE id = v_item.id;

        v_total_shipped := v_total_shipped + v_ship_qty;
    END LOOP;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'TRANSFER_HAS_NO_ITEMS' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.stock_transfers
       SET status = 'IN_TRANSIT',
           shipped_at = NOW(),
           dispatched_by = p_actor_id,
           updated_at = NOW()
     WHERE id = p_transfer_id;

    RETURN jsonb_build_object(
        'transfer_id', p_transfer_id,
        'status', 'IN_TRANSIT',
        'items_count', v_item_count,
        'total_shipped', v_total_shipped
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPC: receive_stock_transfer_atomic (IN_TRANSIT -> RECEIVED | PARTIAL)
--    Routes good qty to to_warehouse, damaged qty to <to_wh>-QUARANTINE,
--    and logs shortages/damages into public.transfer_discrepancies.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_stock_transfer_atomic(
    p_transfer_id UUID,
    p_actor_id UUID,
    p_items JSONB DEFAULT NULL,
    p_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transfer RECORD;
    v_to_wh RECORD;
    v_in_transit_wh_id UUID;
    v_quarantine_wh_id UUID;
    v_item RECORD;
    v_recv_qty INTEGER;
    v_dmg_qty INTEGER;
    v_item_note TEXT;
    v_shortage INTEGER;
    v_in_transit_on_hand INTEGER;
    v_in_transit_reserved INTEGER;
    v_has_discrepancy BOOLEAN := FALSE;
    v_total_received INTEGER := 0;
    v_total_damaged INTEGER := 0;
    v_total_shortage INTEGER := 0;
    v_final_status TEXT;
    v_wh_id UUID;
BEGIN
    SELECT id, from_warehouse_id, to_warehouse_id, status
      INTO v_transfer
      FROM public.stock_transfers
     WHERE id = p_transfer_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSFER_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_transfer.status <> 'IN_TRANSIT' THEN
        RAISE EXCEPTION 'TRANSFER_INVALID_STATUS: expected=IN_TRANSIT, actual=%', v_transfer.status
            USING ERRCODE = 'P0004';
    END IF;

    SELECT id, code, is_virtual INTO v_to_wh
      FROM public.warehouses WHERE id = v_transfer.to_warehouse_id;

    SELECT id INTO v_in_transit_wh_id
      FROM public.warehouses
     WHERE code = 'IN-TRANSIT' AND is_virtual = TRUE;

    SELECT id INTO v_quarantine_wh_id
      FROM public.warehouses
     WHERE code = v_to_wh.code || '-QUARANTINE' AND is_virtual = TRUE;

    IF v_in_transit_wh_id IS NULL THEN
        RAISE EXCEPTION 'IN_TRANSIT_WAREHOUSE_MISSING' USING ERRCODE = 'P0002';
    END IF;

    IF p_items IS NOT NULL THEN
        IF jsonb_typeof(p_items) <> 'array' THEN
            RAISE EXCEPTION 'INVALID_ITEMS_PAYLOAD' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (
            SELECT 1
              FROM jsonb_to_recordset(p_items) AS x(variant_id UUID, qty_received INTEGER, qty_damaged INTEGER, note TEXT)
             WHERE x.variant_id IS NULL
                OR NOT EXISTS (
                    SELECT 1 FROM public.stock_transfer_items sti
                     WHERE sti.transfer_id = p_transfer_id
                       AND sti.variant_id = x.variant_id
                )
        ) THEN
            RAISE EXCEPTION 'TRANSFER_ITEM_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    FOR v_item IN
        SELECT sti.id, sti.variant_id, sti.qty_shipped
          FROM public.stock_transfer_items sti
         WHERE sti.transfer_id = p_transfer_id
         ORDER BY sti.variant_id
         FOR UPDATE
    LOOP
        IF p_items IS NOT NULL THEN
            SELECT x.qty_received, COALESCE(x.qty_damaged, 0), COALESCE(x.note, '')
              INTO v_recv_qty, v_dmg_qty, v_item_note
              FROM jsonb_to_recordset(p_items) AS x(variant_id UUID, qty_received INTEGER, qty_damaged INTEGER, note TEXT)
             WHERE x.variant_id = v_item.variant_id
             LIMIT 1;
            v_recv_qty := COALESCE(v_recv_qty, v_item.qty_shipped);
            v_dmg_qty := COALESCE(v_dmg_qty, 0);
            v_item_note := COALESCE(v_item_note, '');
        ELSE
            v_recv_qty := v_item.qty_shipped;
            v_dmg_qty := 0;
            v_item_note := '';
        END IF;

        IF v_recv_qty < 0 OR v_dmg_qty < 0 OR (v_recv_qty + v_dmg_qty) > v_item.qty_shipped THEN
            RAISE EXCEPTION 'INVALID_RECEIVE_QTY: variant=%, received=%, damaged=%, shipped=%',
                v_item.variant_id, v_recv_qty, v_dmg_qty, v_item.qty_shipped
                USING ERRCODE = 'P0001';
        END IF;

        IF v_dmg_qty > 0 AND v_quarantine_wh_id IS NULL THEN
            RAISE EXCEPTION 'QUARANTINE_WAREHOUSE_MISSING: code=%-QUARANTINE', v_to_wh.code
                USING ERRCODE = 'P0002';
        END IF;

        -- Ensure destination balance rows exist before deterministic locking
        INSERT INTO public.inventory_balances (variant_id, warehouse_id, on_hand, reserved, updated_at)
        VALUES (v_item.variant_id, v_transfer.to_warehouse_id, 0, 0, NOW())
        ON CONFLICT (variant_id, warehouse_id) DO NOTHING;

        IF v_dmg_qty > 0 THEN
            INSERT INTO public.inventory_balances (variant_id, warehouse_id, on_hand, reserved, updated_at)
            VALUES (v_item.variant_id, v_quarantine_wh_id, 0, 0, NOW())
            ON CONFLICT (variant_id, warehouse_id) DO NOTHING;
        END IF;

        -- Lock involved warehouses in deterministic UUID order
        FOR v_wh_id IN
            SELECT DISTINCT u.wh_id
              FROM unnest(
                CASE WHEN v_dmg_qty > 0
                     THEN ARRAY[v_in_transit_wh_id, v_transfer.to_warehouse_id, v_quarantine_wh_id]
                     ELSE ARRAY[v_in_transit_wh_id, v_transfer.to_warehouse_id]
                END
              ) AS u(wh_id)
             ORDER BY u.wh_id
        LOOP
            PERFORM 1 FROM public.inventory_balances
             WHERE variant_id = v_item.variant_id AND warehouse_id = v_wh_id
               FOR UPDATE;
        END LOOP;

        SELECT on_hand, reserved
          INTO v_in_transit_on_hand, v_in_transit_reserved
          FROM public.inventory_balances
         WHERE variant_id = v_item.variant_id
           AND warehouse_id = v_in_transit_wh_id;

        IF NOT FOUND OR (v_in_transit_on_hand - v_in_transit_reserved) < v_item.qty_shipped THEN
            RAISE EXCEPTION 'IN_TRANSIT_STOCK_MISMATCH: variant=%, available=%, shipped=%',
                v_item.variant_id, COALESCE(v_in_transit_on_hand - v_in_transit_reserved, 0), v_item.qty_shipped
                USING ERRCODE = 'P0003';
        END IF;

        -- Clear full shipped qty from IN-TRANSIT (zero stranded transit stock)
        UPDATE public.inventory_balances
           SET on_hand = on_hand - v_item.qty_shipped,
               updated_at = NOW()
         WHERE variant_id = v_item.variant_id
           AND warehouse_id = v_in_transit_wh_id;

        INSERT INTO public.inventory_ledger (
            id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
        ) VALUES (
            public.uuidv7(), v_item.variant_id, v_in_transit_wh_id, -v_item.qty_shipped, 0, 'TRANSFER_OUT_TRANSIT', p_transfer_id, NOW()
        );

        -- Credit good stock to destination warehouse
        IF v_recv_qty > 0 THEN
            UPDATE public.inventory_balances
               SET on_hand = on_hand + v_recv_qty,
                   updated_at = NOW()
             WHERE variant_id = v_item.variant_id
               AND warehouse_id = v_transfer.to_warehouse_id;

            INSERT INTO public.inventory_ledger (
                id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
            ) VALUES (
                public.uuidv7(), v_item.variant_id, v_transfer.to_warehouse_id, v_recv_qty, 0, 'TRANSFER_IN', p_transfer_id, NOW()
            );
        END IF;

        -- Route damaged stock to destination *-QUARANTINE virtual warehouse
        IF v_dmg_qty > 0 THEN
            UPDATE public.inventory_balances
               SET on_hand = on_hand + v_dmg_qty,
                   updated_at = NOW()
             WHERE variant_id = v_item.variant_id
               AND warehouse_id = v_quarantine_wh_id;

            INSERT INTO public.inventory_ledger (
                id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
            ) VALUES (
                public.uuidv7(), v_item.variant_id, v_quarantine_wh_id, v_dmg_qty, 0, 'TRANSFER_DAMAGED_QUARANTINE', p_transfer_id, NOW()
            );
        END IF;

        v_shortage := v_item.qty_shipped - v_recv_qty - v_dmg_qty;
        IF v_dmg_qty > 0 OR v_shortage > 0 THEN
            v_has_discrepancy := TRUE;
            INSERT INTO public.transfer_discrepancies (
                id, transfer_id, variant_id, qty_diff, note, created_at
            ) VALUES (
                public.uuidv7(),
                p_transfer_id,
                v_item.variant_id,
                (v_recv_qty - v_item.qty_shipped),
                TRIM(BOTH ' ' FROM CONCAT_WS('; ',
                    CASE WHEN v_dmg_qty > 0 THEN format('damaged=%s->%s-QUARANTINE', v_dmg_qty, v_to_wh.code) END,
                    CASE WHEN v_shortage > 0 THEN format('shortage=%s', v_shortage) END,
                    NULLIF(v_item_note, ''),
                    NULLIF(p_note, '')
                )),
                NOW()
            );
        END IF;

        UPDATE public.stock_transfer_items
           SET qty_received = v_recv_qty,
               qty_damaged = v_dmg_qty
         WHERE id = v_item.id;

        v_total_received := v_total_received + v_recv_qty;
        v_total_damaged := v_total_damaged + v_dmg_qty;
        v_total_shortage := v_total_shortage + v_shortage;
    END LOOP;

    v_final_status := CASE WHEN v_has_discrepancy THEN 'PARTIAL' ELSE 'RECEIVED' END;

    UPDATE public.stock_transfers
       SET status = v_final_status,
           received_at = NOW(),
           received_by = p_actor_id,
           note = CASE WHEN NULLIF(p_note, '') IS NOT NULL THEN p_note ELSE note END,
           updated_at = NOW()
     WHERE id = p_transfer_id;

    RETURN jsonb_build_object(
        'transfer_id', p_transfer_id,
        'status', v_final_status,
        'total_received', v_total_received,
        'total_damaged', v_total_damaged,
        'total_shortage', v_total_shortage
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RPC: adjust_inventory_atomic (Cycle count, shrinkage, quarantine routing)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_inventory_atomic(
    p_warehouse_id UUID,
    p_variant_id UUID,
    p_delta_qty INTEGER,
    p_reason_code TEXT,
    p_actor_id UUID,
    p_note TEXT DEFAULT '',
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_existing RECORD;
    v_wh RECORD;
    v_quarantine_wh_id UUID := NULL;
    v_route_quarantine BOOLEAN := FALSE;
    v_adj_id UUID;
    v_on_hand INTEGER;
    v_reserved INTEGER;
    v_q_on_hand INTEGER;
    v_q_reserved INTEGER;
    v_abs_qty INTEGER;
    v_first_wh UUID;
    v_second_wh UUID;
    v_new_on_hand INTEGER;
    v_new_available INTEGER;
BEGIN
    IF p_delta_qty IS NULL OR p_delta_qty = 0 THEN
        RAISE EXCEPTION 'INVALID_DELTA_QTY' USING ERRCODE = 'P0001';
    END IF;

    IF p_reason_code NOT IN (
        'CYCLE_COUNT',
        'DAMAGE_QUARANTINE',
        'QUARANTINE_RELEASE',
        'QUARANTINE_WRITE_OFF',
        'SHRINKAGE',
        'FOUND_STOCK',
        'CORRECTION'
    ) THEN
        RAISE EXCEPTION 'INVALID_REASON_CODE: %', p_reason_code USING ERRCODE = 'P0001';
    END IF;

    -- Idempotency replay check
    IF NULLIF(p_idempotency_key, '') IS NOT NULL THEN
        SELECT id, warehouse_id, variant_id, delta_qty, reason_code, quarantine_warehouse_id
          INTO v_existing
          FROM public.inventory_adjustments
         WHERE idempotency_key = p_idempotency_key;

        IF FOUND THEN
            RETURN jsonb_build_object(
                'adjustment_id', v_existing.id,
                'idempotent_replay', TRUE,
                'warehouse_id', v_existing.warehouse_id,
                'variant_id', v_existing.variant_id,
                'delta_qty', v_existing.delta_qty,
                'reason_code', v_existing.reason_code,
                'quarantine_warehouse_id', v_existing.quarantine_warehouse_id
            );
        END IF;
    END IF;

    SELECT id, code, is_virtual INTO v_wh
      FROM public.warehouses
     WHERE id = p_warehouse_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_wh.code = 'IN-TRANSIT' THEN
        RAISE EXCEPTION 'CANNOT_ADJUST_IN_TRANSIT_DIRECTLY' USING ERRCODE = 'P0001';
    END IF;

    -- Sign & warehouse-type business rules
    IF p_reason_code = 'SHRINKAGE' AND p_delta_qty > 0 THEN
        RAISE EXCEPTION 'SHRINKAGE_REQUIRES_NEGATIVE_DELTA' USING ERRCODE = 'P0001';
    END IF;
    IF p_reason_code = 'FOUND_STOCK' AND p_delta_qty < 0 THEN
        RAISE EXCEPTION 'FOUND_STOCK_REQUIRES_POSITIVE_DELTA' USING ERRCODE = 'P0001';
    END IF;
    IF p_reason_code = 'QUARANTINE_WRITE_OFF' THEN
        IF NOT v_wh.is_virtual OR v_wh.code NOT LIKE '%-QUARANTINE' OR p_delta_qty > 0 THEN
            RAISE EXCEPTION 'QUARANTINE_WRITE_OFF_REQUIRES_QUARANTINE_WAREHOUSE_AND_NEGATIVE_DELTA'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    v_abs_qty := ABS(p_delta_qty);

    IF p_reason_code IN ('DAMAGE_QUARANTINE', 'QUARANTINE_RELEASE') THEN
        IF v_wh.is_virtual THEN
            RAISE EXCEPTION 'QUARANTINE_ROUTING_REQUIRES_PHYSICAL_WAREHOUSE' USING ERRCODE = 'P0001';
        END IF;
        IF p_reason_code = 'DAMAGE_QUARANTINE' AND p_delta_qty > 0 THEN
            RAISE EXCEPTION 'DAMAGE_QUARANTINE_REQUIRES_NEGATIVE_DELTA' USING ERRCODE = 'P0001';
        END IF;
        IF p_reason_code = 'QUARANTINE_RELEASE' AND p_delta_qty < 0 THEN
            RAISE EXCEPTION 'QUARANTINE_RELEASE_REQUIRES_POSITIVE_DELTA' USING ERRCODE = 'P0001';
        END IF;

        SELECT id INTO v_quarantine_wh_id
          FROM public.warehouses
         WHERE code = v_wh.code || '-QUARANTINE' AND is_virtual = TRUE;

        IF v_quarantine_wh_id IS NULL THEN
            RAISE EXCEPTION 'QUARANTINE_WAREHOUSE_MISSING: code=%-QUARANTINE', v_wh.code
                USING ERRCODE = 'P0002';
        END IF;

        v_route_quarantine := TRUE;
    END IF;

    -- Ensure balance rows exist before locking
    INSERT INTO public.inventory_balances (variant_id, warehouse_id, on_hand, reserved, updated_at)
    VALUES (p_variant_id, p_warehouse_id, 0, 0, NOW())
    ON CONFLICT (variant_id, warehouse_id) DO NOTHING;

    IF v_route_quarantine THEN
        INSERT INTO public.inventory_balances (variant_id, warehouse_id, on_hand, reserved, updated_at)
        VALUES (p_variant_id, v_quarantine_wh_id, 0, 0, NOW())
        ON CONFLICT (variant_id, warehouse_id) DO NOTHING;

        IF p_warehouse_id < v_quarantine_wh_id THEN
            v_first_wh := p_warehouse_id;
            v_second_wh := v_quarantine_wh_id;
        ELSE
            v_first_wh := v_quarantine_wh_id;
            v_second_wh := p_warehouse_id;
        END IF;

        PERFORM 1 FROM public.inventory_balances
         WHERE variant_id = p_variant_id AND warehouse_id = v_first_wh FOR UPDATE;
        PERFORM 1 FROM public.inventory_balances
         WHERE variant_id = p_variant_id AND warehouse_id = v_second_wh FOR UPDATE;
    ELSE
        PERFORM 1 FROM public.inventory_balances
         WHERE variant_id = p_variant_id AND warehouse_id = p_warehouse_id FOR UPDATE;
    END IF;

    SELECT on_hand, reserved INTO v_on_hand, v_reserved
      FROM public.inventory_balances
     WHERE variant_id = p_variant_id AND warehouse_id = p_warehouse_id;

    IF p_delta_qty < 0 AND (v_on_hand - v_reserved) < v_abs_qty THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: available=%, requested=%',
            (v_on_hand - v_reserved), v_abs_qty
            USING ERRCODE = 'P0003';
    END IF;

    IF p_reason_code = 'QUARANTINE_RELEASE' THEN
        SELECT on_hand, reserved INTO v_q_on_hand, v_q_reserved
          FROM public.inventory_balances
         WHERE variant_id = p_variant_id AND warehouse_id = v_quarantine_wh_id;

        IF (v_q_on_hand - v_q_reserved) < v_abs_qty THEN
            RAISE EXCEPTION 'INSUFFICIENT_QUARANTINE_STOCK: available=%, requested=%',
                (v_q_on_hand - v_q_reserved), v_abs_qty
                USING ERRCODE = 'P0003';
        END IF;
    END IF;

    v_adj_id := public.uuidv7();

    INSERT INTO public.inventory_adjustments (
        id, warehouse_id, variant_id, delta_qty, reason_code, note,
        route_to_quarantine, quarantine_warehouse_id, actor_id, idempotency_key, created_at
    ) VALUES (
        v_adj_id, p_warehouse_id, p_variant_id, p_delta_qty, p_reason_code, COALESCE(p_note, ''),
        v_route_quarantine, v_quarantine_wh_id, p_actor_id, NULLIF(p_idempotency_key, ''), NOW()
    );

    UPDATE public.inventory_balances
       SET on_hand = on_hand + p_delta_qty,
           updated_at = NOW()
     WHERE variant_id = p_variant_id AND warehouse_id = p_warehouse_id
     RETURNING on_hand, available INTO v_new_on_hand, v_new_available;

    IF v_route_quarantine THEN
        UPDATE public.inventory_balances
           SET on_hand = on_hand - p_delta_qty,
               updated_at = NOW()
         WHERE variant_id = p_variant_id AND warehouse_id = v_quarantine_wh_id;

        INSERT INTO public.inventory_ledger (
            id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
        ) VALUES
            (
                public.uuidv7(), p_variant_id, p_warehouse_id, p_delta_qty, 0,
                CASE WHEN p_reason_code = 'DAMAGE_QUARANTINE' THEN 'ADJUSTMENT_TO_QUARANTINE' ELSE 'QUARANTINE_RELEASED' END,
                v_adj_id, NOW()
            ),
            (
                public.uuidv7(), p_variant_id, v_quarantine_wh_id, -p_delta_qty, 0,
                CASE WHEN p_reason_code = 'DAMAGE_QUARANTINE' THEN 'QUARANTINE_IN' ELSE 'QUARANTINE_OUT' END,
                v_adj_id, NOW()
            );
    ELSE
        INSERT INTO public.inventory_ledger (
            id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_id, created_at
        ) VALUES (
            public.uuidv7(), p_variant_id, p_warehouse_id, p_delta_qty, 0,
            'ADJUSTMENT_' || p_reason_code,
            v_adj_id, NOW()
        );
    END IF;

    RETURN jsonb_build_object(
        'adjustment_id', v_adj_id,
        'idempotent_replay', FALSE,
        'warehouse_id', p_warehouse_id,
        'variant_id', p_variant_id,
        'delta_qty', p_delta_qty,
        'reason_code', p_reason_code,
        'quarantine_warehouse_id', v_quarantine_wh_id,
        'on_hand', v_new_on_hand,
        'available', v_new_available
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Lock down RPC execution privileges (service_role only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.dispatch_stock_transfer_atomic(UUID, UUID, JSONB)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_stock_transfer_atomic(UUID, UUID, JSONB)
    TO service_role;

REVOKE ALL ON FUNCTION public.receive_stock_transfer_atomic(UUID, UUID, JSONB, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer_atomic(UUID, UUID, JSONB, TEXT)
    TO service_role;

REVOKE ALL ON FUNCTION public.adjust_inventory_atomic(UUID, UUID, INTEGER, TEXT, UUID, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_inventory_atomic(UUID, UUID, INTEGER, TEXT, UUID, TEXT, TEXT)
    TO service_role;
