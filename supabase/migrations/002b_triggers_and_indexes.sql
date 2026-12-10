-- KOMA STUDIO — Post-Data Migration 002b (Triggers & Partial HNSW Index)
-- DO NOT RUN in Phase 0 Pre-Data! Run ONLY after Data Pipeline COPY FREEZE + VACUUM ANALYZE.

SET maintenance_work_mem = '128MB';

-- Partial HNSW index for 768d FashionSigLIP visual search (only in-stock products)
CREATE INDEX IF NOT EXISTS idx_products_embedding_hnsw
    ON public.products
    USING hnsw (embedding extensions.vector_cosine_ops)
    WHERE embedding IS NOT NULL AND status = 'ACTIVE';

-- Hot query indexes for orders & inventory
CREATE INDEX IF NOT EXISTS idx_orders_created_channel
    ON public.orders (created_at DESC, channel, status);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_variant_wh
    ON public.inventory_balances (variant_id, warehouse_id);

CREATE INDEX IF NOT EXISTS idx_user_events_occurred_type
    ON public.user_events (occurred_at DESC, event_type);
