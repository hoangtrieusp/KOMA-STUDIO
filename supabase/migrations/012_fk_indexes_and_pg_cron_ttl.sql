-- ============================================================================
-- Migration 012: P0 Foreign-Key Indexes & Safe pg_cron TTL Retention (Stage 4C)
-- ============================================================================
-- Target: Supabase Postgres 17.x Free Tier (< 500 MB storage ceiling)
-- Safety:
--   1. Idempotent (`CREATE INDEX IF NOT EXISTS`, `cron.unschedule` before `schedule`).
--   2. Transaction-safe (omits CONCURRENTLY so Supabase migration runner succeeds).
--   3. pgvector 0.8.2 guard (CVE-2026-103484): HNSW only — DO NOT add IVFFlat indexes.
--   4. Schedules expressed in UTC, aligned to 03:45–03:55 Asia/Ho_Chi_Minh (ICT, UTC+7).
--   5. Never purges ACTIVE stock_reservations or active (unrevoked, unexpired) refresh_tokens.
-- ============================================================================

-- 1. P0 Foreign-Key & Operational Lookup Indexes
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_warehouse_created
    ON public.inventory_ledger (warehouse_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_cashier_id
    ON public.orders (cashier_id)
    WHERE cashier_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_voucher_id
    ON public.orders (voucher_id)
    WHERE voucher_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
    ON public.refresh_tokens (expires_at);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_active_user
    ON public.refresh_tokens (user_id)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_stock_reservations_terminal_created
    ON public.stock_reservations (status, created_at)
    WHERE status IN ('COMMITTED', 'RELEASED', 'EXPIRED');

-- 2. Safe pg_cron TTL Retention Jobs (keeps Supabase Free < 500 MB)
-- Existing jobs from migrations 004 & 008 remain untouched:
--   - koma_ttl_user_events_60d
--   - koma_ttl_cron_history_7d
--   - koma_release_expired_reservations_5m
--   - koma_ttl_ai_insights_30d
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname IN (
            'koma_ttl_refresh_tokens_7d',
            'koma_ttl_stock_reservations_30d'
        );

        -- 03:45 ICT (20:45 UTC): purge expired or revoked refresh tokens older than 7 days
        PERFORM cron.schedule(
            'koma_ttl_refresh_tokens_7d',
            '45 20 * * *',
            $cmd$
            DELETE FROM public.refresh_tokens
            WHERE expires_at < now() - interval '7 days'
               OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days');
            $cmd$
        );

        -- 03:50 ICT (20:50 UTC): purge terminal stock reservations older than 30 days
        PERFORM cron.schedule(
            'koma_ttl_stock_reservations_30d',
            '50 20 * * *',
            $cmd$
            DELETE FROM public.stock_reservations
            WHERE status IN ('COMMITTED', 'RELEASED', 'EXPIRED')
              AND created_at < now() - interval '30 days';
            $cmd$
        );
    END IF;
END;
$$;
