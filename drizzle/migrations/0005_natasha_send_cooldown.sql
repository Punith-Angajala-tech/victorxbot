ALTER TABLE public.natasha_conversations ADD COLUMN last_request_at timestamptz;
REVOKE INSERT, UPDATE ON public.natasha_conversations FROM authenticated;
GRANT INSERT (user_id, messages, updated_at) ON public.natasha_conversations TO authenticated;
GRANT UPDATE (messages, updated_at) ON public.natasha_conversations TO authenticated;
CREATE OR REPLACE FUNCTION public.claim_natasha_request_slot()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_rows integer;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  INSERT INTO public.natasha_conversations (user_id, last_request_at)
  VALUES (v_user_id, v_now)
  ON CONFLICT (user_id) DO UPDATE
    SET last_request_at = EXCLUDED.last_request_at
    WHERE public.natasha_conversations.last_request_at IS NULL
       OR public.natasha_conversations.last_request_at <= v_now - interval '2 seconds';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_natasha_request_slot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_natasha_request_slot() TO authenticated;