ALTER TABLE public.audit_events
  ADD COLUMN IF NOT EXISTS hash_version SMALLINT NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.append_audit_event(
  p_actor_id UUID, p_action TEXT, p_entity_type TEXT, p_entity_id UUID, p_payload JSONB
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_prev TEXT;
  v_hash TEXT;
  v_payload JSONB := COALESCE(p_payload, '{}'::jsonb);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.audit_events_chain'));
  SELECT event_hash INTO v_prev FROM public.audit_events
   ORDER BY created_at DESC, id DESC LIMIT 1;
  v_prev := COALESCE(v_prev, repeat('0', 64));
  v_hash := encode(extensions.digest(
    v_prev || '|' || COALESCE(p_actor_id::text, '') || '|' || p_action || '|' || p_entity_type
    || '|' || COALESCE(p_entity_id::text, '') || '|' || v_payload::text, 'sha256'), 'hex');
  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, payload,
    prev_hash, event_hash, created_at, hash_version)
  VALUES (p_actor_id, p_action, p_entity_type, p_entity_id, v_payload,
    v_prev, v_hash, clock_timestamp(), 2);
  RETURN v_hash;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_audit_chain()
RETURNS TABLE (event_id UUID, problem TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT e.id, 'FORK' FROM public.audit_events e
   WHERE e.prev_hash IN (SELECT prev_hash FROM public.audit_events
                          GROUP BY prev_hash HAVING count(*) > 1)
  UNION ALL
  SELECT e.id, 'MISSING_PARENT' FROM public.audit_events e
   WHERE e.prev_hash <> repeat('0', 64)
     AND NOT EXISTS (SELECT 1 FROM public.audit_events p WHERE p.event_hash = e.prev_hash)
  UNION ALL
  SELECT e.id, 'HASH_MISMATCH' FROM public.audit_events e
   WHERE e.hash_version = 2 AND e.event_hash <> encode(extensions.digest(
     e.prev_hash || '|' || COALESCE(e.actor_id::text, '') || '|' || e.action || '|'
     || e.entity_type || '|' || COALESCE(e.entity_id::text, '') || '|' || e.payload::text,
     'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION public.append_audit_event(UUID, TEXT, TEXT, UUID, JSONB)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_audit_chain() FROM PUBLIC, anon, authenticated;