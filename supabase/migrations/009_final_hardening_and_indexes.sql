-- ============================================================================
-- Migration 009: Final Concurrency Hardening & Production Indexes (PR #4)
-- ============================================================================
-- 1. Serialize hash-chain reads/inserts in public.anonymize_user_account via
--    pg_advisory_xact_lock to prevent concurrent audit_events chain forks.
-- 2. Enforce deterministic (variant_id, warehouse_id, id) lock ordering in
--    public.release_expired_reservations_atomic to prevent deadlocks against
--    concurrent batch reserve/deduct calls.
-- 3. Add 4 production indexes for audit chain head lookup, PDPL anonymization
--    scans, voucher redemption per-user checks, and active category listings.
-- ============================================================================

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

    -- Serialize concurrent audit hash-chain appends to prevent chain forks
    PERFORM pg_advisory_xact_lock(hashtext('public.audit_events_chain'));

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
    -- Lock expired batch with SKIP LOCKED, then acquire inventory_balances locks
    -- in deterministic (variant_id, warehouse_id, id) order to prevent deadlocks.
    FOR v_res IN
        WITH expired_batch AS (
            SELECT id, variant_id, warehouse_id, qty
              FROM public.stock_reservations
             WHERE status = 'ACTIVE'
               AND expires_at <= NOW()
             ORDER BY expires_at ASC
             LIMIT GREATEST(1, p_limit)
             FOR UPDATE SKIP LOCKED
        )
        SELECT id, variant_id, warehouse_id, qty
          FROM expired_batch
         ORDER BY variant_id, warehouse_id, id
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

-- Production indexes for high-frequency lookups & PDPL scans
CREATE INDEX IF NOT EXISTS idx_audit_events_created_id_desc
    ON public.audit_events (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_user_events_user_id
    ON public.user_events (user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_voucher_user
    ON public.voucher_redemptions (voucher_id, user_id);

CREATE INDEX IF NOT EXISTS idx_products_category_active
    ON public.products (category_id, created_at DESC)
    WHERE is_active = TRUE;
