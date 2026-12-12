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

CREATE OR REPLACE FUNCTION public.prevent_audit_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_events is append-only; % is prohibited', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON public.audit_events;
CREATE TRIGGER trg_audit_events_immutable
    BEFORE UPDATE OR DELETE ON public.audit_events
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_events_mutation();
