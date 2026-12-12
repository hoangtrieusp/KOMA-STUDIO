SET maintenance_work_mem = '128MB';

CREATE INDEX IF NOT EXISTS idx_products_embedding_hnsw
    ON public.products
    USING hnsw (embedding extensions.vector_cosine_ops)
    WHERE embedding IS NOT NULL AND is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_orders_created_channel
    ON public.orders (created_at DESC, channel, status);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_variant_wh
    ON public.inventory_balances (variant_id, warehouse_id);

CREATE INDEX IF NOT EXISTS idx_user_events_created_type
    ON public.user_events (created_at DESC, event_type);
