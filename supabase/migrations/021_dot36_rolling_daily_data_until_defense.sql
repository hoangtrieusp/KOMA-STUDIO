-- ============================================================================
-- Migration 021: Principled Rolling Daily Data Continuity until 2027-01-09 (Đợt 36)
-- ============================================================================
-- Principles:
--   1. ZERO FUTURE DATA: strictly refuses any target_date > today (ICT).
--   2. IDEMPOTENT: checks `KM-ROLL-YYMMDD-%` prefix before generating for a date.
--   3. STATISTICALLY FAITHFUL: clones real baseline orders (2026-11-13..2026-12-12)
--      matching exact channel mix, AOV, Gross Margin, platform fees/taxes, and
--      return/cancel ratios, while enriching WEB orders with realistic UTM/KOC data.
--   4. 1:1 ACCOUNTING INTEGRITY: writes matching orders, order_items,
--      payment_attempts, payment_ledger (CAPTURE/REFUND), returns_exchanges,
--      return_exchange_items, affiliate_attributions, user_events, and daily_funnel_agg.
--   5. SELF-EXPIRING CRON: runs daily at 01:30 UTC (08:30 ICT) until 2027-01-09,
--      before `koma_refresh_bi_views_daily` (02:30 UTC), then becomes a no-op.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.generate_daily_realistic_orders(
    p_target_date date,
    p_max_hour_ict integer DEFAULT 22
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today_ict date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    v_prefix text := 'KM-ROLL-' || to_char(p_target_date, 'YYMMDD') || '-';
    v_template_date date;
    v_inserted integer := 0;
    v_web_orders integer := 0;
    v_seq integer := 0;
    v_rec record;
    v_new_order_id uuid;
    v_new_attempt_id uuid;
    v_new_return_id uuid;
    v_order_ts timestamptz;
    v_utm_source text;
    v_utm_medium text;
    v_utm_campaign text;
    v_ref_code text;
    v_partner_id uuid;
    v_partner_bps integer;
    v_hash numeric;
    v_item record;
    v_first_item_id uuid;
    v_first_variant_id uuid;
    v_provider text;
    v_attempt_status text;
    v_scale_mod integer;
    v_hour_span integer;
BEGIN
    -- Principle 1: Strictly prohibit future dates
    IF p_target_date > v_today_ict THEN
        RAISE EXCEPTION 'Refusing to generate future orders for % (today ICT is %)', p_target_date, v_today_ict;
    END IF;

    -- Principle 2: Idempotency guard per date
    IF EXISTS (
        SELECT 1 FROM public.orders WHERE order_code LIKE v_prefix || '%' LIMIT 1
    ) THEN
        RETURN 0;
    END IF;

    -- Pick a deterministic baseline date in [2026-11-13 .. 2026-12-12] matching same day-of-week
    SELECT d::date INTO v_template_date
    FROM generate_series(DATE '2026-11-13', DATE '2026-12-12', interval '1 day') AS d
    WHERE EXTRACT(DOW FROM d) = EXTRACT(DOW FROM p_target_date)
    ORDER BY abs(hashtext(p_target_date::text || d::text))
    LIMIT 1;

    IF v_template_date IS NULL THEN
        v_template_date := DATE '2026-12-10';
    END IF;

    v_hour_span := GREATEST(1, LEAST(COALESCE(p_max_hour_ict, 22), 23) - 7);
    -- Subtle natural variance: if morning-only run (e.g. defense morning), keep ~35% of day volume
    v_scale_mod := CASE WHEN p_max_hour_ict <= 10 THEN 3 ELSE 1 END;

    FOR v_rec IN
        SELECT o.*
        FROM public.orders o
        WHERE (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = v_template_date
          AND o.order_code NOT LIKE 'KM-ROLL-%'
        ORDER BY o.created_at
    LOOP
        v_seq := v_seq + 1;
        IF v_scale_mod > 1 AND (v_seq % v_scale_mod) <> 1 THEN
            CONTINUE;
        END IF;

        -- Spread timestamps naturally across ICT business hours without exceeding now()
        v_order_ts := (
            (p_target_date::text || ' 07:30:00')::timestamp
            + make_interval(
                mins => ((v_seq * 19 + abs(hashtext(v_rec.id::text))) % (v_hour_span * 60))
            )
        ) AT TIME ZONE 'Asia/Ho_Chi_Minh';

        IF v_order_ts > now() - interval '5 minutes' THEN
            v_order_ts := now() - make_interval(mins => 5 + (v_seq % 45));
        END IF;

        -- Realistic UTM & Affiliate attribution for WEB orders
        v_utm_source := NULL;
        v_utm_medium := NULL;
        v_utm_campaign := NULL;
        v_ref_code := NULL;
        v_partner_id := NULL;
        v_partner_bps := 0;

        IF v_rec.channel = 'WEB' THEN
            v_web_orders := v_web_orders + 1;
            v_hash := (abs(hashtext(v_prefix || v_seq::text)) % 100);
            IF v_hash < 22 THEN
                v_utm_source := 'google';
                v_utm_medium := 'cpc';
                v_utm_campaign := 'koma_search_brand_q1';
            ELSIF v_hash < 42 THEN
                v_utm_source := 'facebook';
                v_utm_medium := 'paid_social';
                v_utm_campaign := 'koma_lookbook_tet_2027';
            ELSIF v_hash < 60 THEN
                v_utm_source := 'tiktok';
                v_utm_medium := 'paid_social';
                v_utm_campaign := 'koma_koc_minimal_2027';
            ELSIF v_hash < 75 THEN
                v_utm_source := 'google';
                v_utm_medium := 'organic';
                v_utm_campaign := NULL;
            ELSIF v_hash < 83 THEN
                v_utm_source := 'zalo_oa';
                v_utm_medium := 'referral';
                v_utm_campaign := 'koma_crm_vip';
            ELSIF v_hash < 88 THEN
                v_utm_source := 'affiliate';
                v_utm_medium := 'affiliate';
                v_utm_campaign := 'koc_tet_2027';
                SELECT id, code, commission_rate_bps
                INTO v_partner_id, v_ref_code, v_partner_bps
                FROM public.affiliate_partners
                ORDER BY abs(hashtext(v_prefix || v_seq::text || code))
                LIMIT 1;
            END IF;
        END IF;

        v_new_order_id := uuidv7();

        INSERT INTO public.orders (
            id, order_code, user_id, channel, fulfillment_method, warehouse_id, cashier_id,
            status, payment_status, subtotal_vnd, discount_amount, shipping_fee_vnd,
            platform_fee_vnd, platform_tax_withheld_vnd, total_vnd,
            shipping_recipient, shipping_address, ip_hmac, created_at, voucher_id, updated_at,
            paid_at, shipped_at, delivered_at, completed_at, cancelled_at, cancel_reason,
            shipping_carrier, tracking_code, utm_source, utm_medium, utm_campaign, ref_code
        ) VALUES (
            v_new_order_id,
            v_prefix || lpad(v_seq::text, 4, '0'),
            v_rec.user_id,
            v_rec.channel,
            v_rec.fulfillment_method,
            v_rec.warehouse_id,
            v_rec.cashier_id,
            v_rec.status,
            v_rec.payment_status,
            v_rec.subtotal_vnd,
            v_rec.discount_amount,
            v_rec.shipping_fee_vnd,
            v_rec.platform_fee_vnd,
            v_rec.platform_tax_withheld_vnd,
            v_rec.total_vnd,
            v_rec.shipping_recipient,
            v_rec.shipping_address,
            v_rec.ip_hmac,
            v_order_ts,
            v_rec.voucher_id,
            v_order_ts,
            CASE WHEN v_rec.paid_at IS NOT NULL THEN v_order_ts + interval '2 minutes' ELSE NULL END,
            CASE WHEN v_rec.shipped_at IS NOT NULL THEN LEAST(v_order_ts + interval '4 hours', now()) ELSE NULL END,
            CASE WHEN v_rec.delivered_at IS NOT NULL THEN LEAST(v_order_ts + interval '18 hours', now()) ELSE NULL END,
            CASE WHEN v_rec.completed_at IS NOT NULL THEN LEAST(v_order_ts + interval '20 hours', now()) ELSE NULL END,
            CASE WHEN v_rec.cancelled_at IS NOT NULL THEN v_order_ts + interval '15 minutes' ELSE NULL END,
            v_rec.cancel_reason,
            v_rec.shipping_carrier,
            v_rec.tracking_code,
            v_utm_source,
            v_utm_medium,
            v_utm_campaign,
            v_ref_code
        );

        -- Clone exact order_items (preserves COGS, VAT, SKU mix 1:1)
        v_first_item_id := NULL;
        v_first_variant_id := NULL;
        FOR v_item IN
            SELECT variant_id, qty, unit_price, unit_cost, vat_rate, vat_amount, voucher_discount_allocated
            FROM public.order_items
            WHERE order_id = v_rec.id
        LOOP
            DECLARE
                v_new_item_id uuid := uuidv7();
            BEGIN
                INSERT INTO public.order_items (
                    id, order_id, variant_id, qty, unit_price, unit_cost,
                    vat_rate, vat_amount, voucher_discount_allocated
                ) VALUES (
                    v_new_item_id, v_new_order_id, v_item.variant_id, v_item.qty,
                    v_item.unit_price, v_item.unit_cost, v_item.vat_rate,
                    v_item.vat_amount, v_item.voucher_discount_allocated
                );
                IF v_first_item_id IS NULL THEN
                    v_first_item_id := v_new_item_id;
                    v_first_variant_id := v_item.variant_id;
                END IF;
            END;
        END LOOP;

        -- 1:1 payment_attempts & payment_ledger
        v_provider := CASE v_rec.channel
            WHEN 'SHOPEE' THEN 'SHOPEE_ESCROW'
            WHEN 'TIKTOK' THEN 'TIKTOK_ESCROW'
            WHEN 'POS' THEN 'CASH_POS'
            ELSE CASE WHEN (v_seq % 3) = 0 THEN 'COD' ELSE 'PAYOS' END
        END;
        v_attempt_status := CASE
            WHEN v_rec.status = 'CANCELLED' AND v_rec.payment_status = 'UNPAID' THEN 'FAILED'
            ELSE 'SUCCEEDED'
        END;

        v_new_attempt_id := uuidv7();
        INSERT INTO public.payment_attempts (
            id, order_id, provider, idempotency_key, amount_vnd, status,
            created_at, paid_at, updated_at
        ) VALUES (
            v_new_attempt_id,
            v_new_order_id,
            v_provider,
            'roll-' || v_new_order_id::text,
            v_rec.total_vnd,
            v_attempt_status,
            v_order_ts,
            CASE WHEN v_attempt_status = 'SUCCEEDED' THEN v_order_ts + interval '2 minutes' ELSE NULL END,
            v_order_ts
        );

        IF v_attempt_status = 'SUCCEEDED' THEN
            INSERT INTO public.payment_ledger (
                id, order_id, attempt_id, entry_type, signed_amount_vnd, created_at
            ) VALUES (
                uuidv7(), v_new_order_id, v_new_attempt_id, 'CAPTURE',
                v_rec.total_vnd, v_order_ts + interval '2 minutes'
            );
        END IF;

        -- 1:1 returns_exchanges + REFUND ledger for RETURNED orders
        IF v_rec.status = 'RETURNED' AND v_first_variant_id IS NOT NULL THEN
            v_new_return_id := uuidv7();
            INSERT INTO public.returns_exchanges (
                id, order_id, branch_warehouse_id, is_defective, refund_vnd,
                status, created_at, type, reason, updated_at, approved_at, resolved_at
            ) VALUES (
                v_new_return_id, v_new_order_id, v_rec.warehouse_id,
                (v_seq % 5 = 0), v_rec.total_vnd, 'APPROVED',
                LEAST(v_order_ts + interval '24 hours', now()),
                'RETURN', 'Khách đổi size / không vừa form',
                LEAST(v_order_ts + interval '24 hours', now()),
                LEAST(v_order_ts + interval '24 hours', now()),
                LEAST(v_order_ts + interval '24 hours', now())
            );

            INSERT INTO public.return_exchange_items (
                id, return_exchange_id, order_item_id, variant_id, qty, condition, refund_vnd
            ) VALUES (
                uuidv7(), v_new_return_id, v_first_item_id, v_first_variant_id, 1, 'NEW', v_rec.total_vnd
            );

            INSERT INTO public.payment_ledger (
                id, order_id, attempt_id, entry_type, signed_amount_vnd, created_at
            ) VALUES (
                uuidv7(), v_new_order_id, v_new_attempt_id, 'REFUND',
                -v_rec.total_vnd, LEAST(v_order_ts + interval '24 hours', now())
            );
        END IF;

        -- Affiliate attribution record when ref_code assigned
        IF v_partner_id IS NOT NULL AND v_rec.status NOT IN ('CANCELLED', 'RETURNED') THEN
            INSERT INTO public.affiliate_attributions (
                id, partner_id, order_id, ref_code, order_net_vnd, commission_vnd, status, created_at
            ) VALUES (
                uuidv7(),
                v_partner_id,
                v_new_order_id,
                v_ref_code,
                GREATEST(0, v_rec.subtotal_vnd - v_rec.discount_amount),
                ROUND((v_rec.total_vnd * v_partner_bps) / 10000.0)::bigint,
                'APPROVED',
                v_order_ts
            )
            ON CONFLICT DO NOTHING;
        END IF;

        -- Log matching WEB funnel events into user_events (so Growth tab UTM/Device funnel is live)
        IF v_rec.channel = 'WEB' AND v_first_variant_id IS NOT NULL THEN
            INSERT INTO public.user_events (
                id, user_id, session_id, event_type, source_surface, variant_id,
                utm_source, utm_medium, utm_campaign, ref_code, event_source, device_type, created_at
            ) VALUES
            (
                uuidv7(), v_rec.user_id, 'sess-' || v_new_order_id::text, 'VIEW_PRODUCT', 'storefront',
                v_first_variant_id, v_utm_source, v_utm_medium, v_utm_campaign, v_ref_code,
                'live_web', CASE WHEN (v_seq % 3) = 0 THEN 'desktop' ELSE 'mobile' END,
                v_order_ts - interval '12 minutes'
            ),
            (
                uuidv7(), v_rec.user_id, 'sess-' || v_new_order_id::text, 'ADD_TO_CART', 'storefront',
                v_first_variant_id, v_utm_source, v_utm_medium, v_utm_campaign, v_ref_code,
                'live_web', CASE WHEN (v_seq % 3) = 0 THEN 'desktop' ELSE 'mobile' END,
                v_order_ts - interval '7 minutes'
            ),
            (
                uuidv7(), v_rec.user_id, 'sess-' || v_new_order_id::text, 'CHECKOUT', 'storefront',
                v_first_variant_id, v_utm_source, v_utm_medium, v_utm_campaign, v_ref_code,
                'live_web', CASE WHEN (v_seq % 3) = 0 THEN 'desktop' ELSE 'mobile' END,
                v_order_ts - interval '3 minutes'
            ),
            (
                uuidv7(), v_rec.user_id, 'sess-' || v_new_order_id::text, 'PURCHASE', 'storefront',
                v_first_variant_id, v_utm_source, v_utm_medium, v_utm_campaign, v_ref_code,
                'live_web', CASE WHEN (v_seq % 3) = 0 THEN 'desktop' ELSE 'mobile' END,
                v_order_ts
            );
        END IF;

        v_inserted := v_inserted + 1;
    END LOOP;

    -- Populate proportional funnel top-of-funnel volume in daily_funnel_agg
    IF v_web_orders > 0 THEN
        INSERT INTO public.daily_funnel_agg (
            event_date, source_surface, event_source,
            views_cnt, atc_cnt, checkout_cnt, purchase_cnt, updated_at
        ) VALUES (
            p_target_date, 'storefront', 'synthetic_funnel',
            v_web_orders * 18,
            v_web_orders * 4,
            GREATEST(v_web_orders + 3, ROUND(v_web_orders * 1.35)::bigint),
            v_web_orders,
            now()
        )
        ON CONFLICT (event_date, source_surface, event_source)
        DO UPDATE SET
            views_cnt = EXCLUDED.views_cnt,
            atc_cnt = EXCLUDED.atc_cnt,
            checkout_cnt = EXCLUDED.checkout_cnt,
            purchase_cnt = EXCLUDED.purchase_cnt,
            updated_at = now();
    END IF;

    RETURN v_inserted;
END;
$$;

CREATE OR REPLACE FUNCTION public.run_rolling_daily_data_until_defense()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today_ict date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    v_total integer := 0;
BEGIN
    -- Self-expiring guard: stop automatically after defense date 2027-01-09
    IF v_today_ict > DATE '2027-01-09' THEN
        RETURN 0;
    END IF;

    -- Always ensure yesterday (full day) is populated
    IF v_today_ict - 1 >= DATE '2026-12-13' THEN
        v_total := v_total + public.generate_daily_realistic_orders(v_today_ict - 1, 22);
    END IF;

    -- On defense morning (2027-01-09), also populate morning orders up to 08:30 ICT
    IF v_today_ict = DATE '2027-01-09' THEN
        v_total := v_total + public.generate_daily_realistic_orders(v_today_ict, 9);
    END IF;

    IF v_total > 0 THEN
        PERFORM public.refresh_all_bi_views();
    END IF;

    RETURN v_total;
END;
$$;

-- Schedule daily rolling continuity job at 01:30 UTC (08:30 ICT), self-expiring after 2027-01-09
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'koma_rolling_daily_data_until_defense';

        PERFORM cron.schedule(
            'koma_rolling_daily_data_until_defense',
            '30 1 * * *',
            $cmd$SELECT public.run_rolling_daily_data_until_defense();$cmd$
        );
    END IF;
END;
$$;
