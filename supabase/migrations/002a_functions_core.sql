-- Pre-Data Core Functions (Law BVDLCN 91/2025 Anonymization & Audit Chain Helper)
CREATE OR REPLACE FUNCTION public.anonymize_user_account(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_anon_tag TEXT := encode(extensions.digest(p_user_id::text || clock_timestamp()::text, 'sha256'), 'hex');
BEGIN
  UPDATE public.users
  SET email = 'anon_' || left(v_anon_tag, 16) || '@anonymized.local',
      full_name = 'Nguoi dung da an danh',
      phone_hmac = 'ANON_' || left(v_anon_tag, 32),
      is_anonymized = TRUE,
      anonymized_at = NOW()
  WHERE id = p_user_id AND is_anonymized = FALSE;

  UPDATE public.orders
  SET shipping_recipient = 'Da an danh',
      shipping_address = 'Da xoa theo Dieu 14 Luat 91/2025'
  WHERE user_id = p_user_id;
END;
$$;
