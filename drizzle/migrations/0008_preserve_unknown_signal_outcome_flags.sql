CREATE OR REPLACE FUNCTION public.record_signal_outcome_json(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_signal_id uuid;
  v_outcome text;
  v_simulated_pnl numeric;
  v_tp1_hit boolean;
  v_tp2_hit boolean;
  v_sl_hit boolean;
  v_outcome_at timestamptz;
  v_notes text;
  v_amendment_reason text;
BEGIN
  IF p_input IS NULL OR jsonb_typeof(p_input) <> 'object' THEN
    RAISE EXCEPTION 'Outcome details are required';
  END IF;

  v_signal_id := (p_input->>'signalId')::uuid;
  v_outcome := p_input->>'outcome';
  v_simulated_pnl := (p_input->>'simulatedPnl')::numeric;
  v_tp1_hit := CASE WHEN NOT (p_input ? 'tp1Hit') OR p_input->'tp1Hit' = 'null'::jsonb THEN NULL ELSE (p_input->>'tp1Hit')::boolean END;
  v_tp2_hit := CASE WHEN NOT (p_input ? 'tp2Hit') OR p_input->'tp2Hit' = 'null'::jsonb THEN NULL ELSE (p_input->>'tp2Hit')::boolean END;
  v_sl_hit := CASE WHEN NOT (p_input ? 'slHit') OR p_input->'slHit' = 'null'::jsonb THEN NULL ELSE (p_input->>'slHit')::boolean END;
  v_outcome_at := (p_input->>'outcomeAt')::timestamptz;
  v_notes := CASE WHEN NOT (p_input ? 'notes') OR p_input->'notes' = 'null'::jsonb THEN NULL ELSE p_input->>'notes' END;
  v_amendment_reason := CASE WHEN NOT (p_input ? 'amendmentReason') OR p_input->'amendmentReason' = 'null'::jsonb THEN NULL ELSE p_input->>'amendmentReason' END;

  RETURN public.record_signal_outcome(
    v_signal_id,
    v_outcome,
    v_simulated_pnl,
    v_tp1_hit,
    v_tp2_hit,
    v_sl_hit,
    v_outcome_at,
    v_notes,
    v_amendment_reason
  );
END;
$$;
REVOKE ALL ON FUNCTION public.record_signal_outcome_json(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_signal_outcome_json(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_signal_outcome_json(jsonb) TO authenticated, service_role;