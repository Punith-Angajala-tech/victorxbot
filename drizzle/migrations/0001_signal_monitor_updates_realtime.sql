CREATE OR REPLACE FUNCTION public.record_signal_monitoring_update(p_signal_id uuid, p_reason text, p_triggering_event text, p_market_data_ref jsonb DEFAULT '{}'::jsonb, p_validation_ref jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_signal public.signal_records%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_signal FROM public.signal_records WHERE id = p_signal_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Signal not found or not owned by this account'; END IF;
  IF v_signal.current_status NOT IN ('ACTIVE', 'UPDATED') THEN RAISE EXCEPTION 'Only active signals can receive monitoring updates'; END IF;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (v_user_id, p_signal_id, v_signal.current_status, 'UPDATED', COALESCE(p_reason, ''), COALESCE(p_triggering_event, 'market_monitor_update'), COALESCE(p_market_data_ref, '{}'::jsonb), COALESCE(p_validation_ref, '{}'::jsonb));
  UPDATE public.signal_records SET current_status = 'UPDATED', updated_at = now() WHERE id = p_signal_id AND user_id = v_user_id;
  RETURN jsonb_build_object('updated', true, 'previousStatus', v_signal.current_status, 'status', 'UPDATED');
END;
$$;
REVOKE ALL ON FUNCTION public.record_signal_monitoring_update(uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_signal_monitoring_update(uuid, text, text, jsonb, jsonb) TO authenticated, service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE public.signal_records, public.signal_lifecycle_events, public.signal_notifications, public.scheduler_state;