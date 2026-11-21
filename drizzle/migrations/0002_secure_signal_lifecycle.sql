ALTER TABLE public.signal_lifecycle_events ADD COLUMN monitoring_key text;
CREATE UNIQUE INDEX signal_lifecycle_monitoring_dedupe_idx ON public.signal_lifecycle_events (user_id, signal_id, monitoring_key) WHERE monitoring_key IS NOT NULL;

REVOKE ALL ON FUNCTION public.begin_pipeline_execution(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.finish_pipeline_execution(uuid, text, jsonb, jsonb, text[], boolean, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_signal_record(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.transition_signal(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_signal_monitoring_update(uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.begin_pipeline_execution_secure(p_user_id uuid, p_execution_key text, p_config_version text, p_data_provenance text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_execution_id uuid;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'User identity is required'; END IF;
  IF p_execution_key IS NULL OR length(p_execution_key) < 1 OR length(p_execution_key) > 512 THEN RAISE EXCEPTION 'Invalid execution key'; END IF;
  BEGIN
    INSERT INTO public.pipeline_executions (user_id, execution_key, status, data_provenance, config_version)
    VALUES (p_user_id, p_execution_key, 'running', p_data_provenance, p_config_version)
    RETURNING id INTO v_execution_id;
    RETURN jsonb_build_object('claimed', true, 'id', v_execution_id);
  EXCEPTION WHEN unique_violation THEN
    SELECT id INTO v_execution_id FROM public.pipeline_executions WHERE user_id = p_user_id AND execution_key = p_execution_key;
    RETURN jsonb_build_object('claimed', false, 'id', v_execution_id);
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_pipeline_execution_secure(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_pipeline_execution_secure(uuid, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_pipeline_execution_secure(p_user_id uuid, p_execution_id uuid, p_status text, p_dependency_status jsonb, p_stage_results jsonb, p_failure_reasons text[], p_retry_eligible boolean, p_result_signal_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated_id uuid;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'User identity is required'; END IF;
  IF p_status NOT IN ('completed', 'failed', 'paused') THEN RAISE EXCEPTION 'Invalid terminal pipeline status'; END IF;
  UPDATE public.pipeline_executions
  SET status = p_status,
      finished_at = now(),
      duration_ms = GREATEST(0, floor(extract(epoch FROM (now() - started_at)) * 1000)::integer),
      dependency_status = COALESCE(p_dependency_status, '{}'::jsonb),
      stage_results = COALESCE(p_stage_results, '[]'::jsonb),
      failure_reasons = COALESCE(p_failure_reasons, ARRAY[]::text[]),
      retry_eligible = COALESCE(p_retry_eligible, false),
      result_signal_id = p_result_signal_id
  WHERE id = p_execution_id AND user_id = p_user_id AND status = 'running'
  RETURNING id INTO v_updated_id;
  IF v_updated_id IS NULL THEN RAISE EXCEPTION 'Pipeline run is missing or already finalized'; END IF;
  RETURN jsonb_build_object('finished', true, 'id', v_updated_id, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.finish_pipeline_execution_secure(uuid, uuid, text, jsonb, jsonb, text[], boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_pipeline_execution_secure(uuid, uuid, text, jsonb, jsonb, text[], boolean, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.create_signal_record_secure(p_user_id uuid, p_record jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idempotency_id uuid;
  v_signal_id uuid;
  v_existing_id uuid;
  v_existing_status text;
  v_key text;
  v_analysis_at timestamptz;
  v_recommended_status text;
  v_final_status text;
  v_market_ref jsonb;
  v_validation_ref jsonb;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'User identity is required'; END IF;
  v_key := p_record->>'idempotencyKey';
  IF v_key IS NULL OR length(v_key) < 1 OR length(v_key) > 512 THEN RAISE EXCEPTION 'Invalid signal idempotency key'; END IF;
  v_recommended_status := p_record->>'recommendedStatus';
  IF v_recommended_status NOT IN ('APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED', 'REJECTED', 'INSUFFICIENT EVIDENCE') THEN RAISE EXCEPTION 'Invalid signal quality decision'; END IF;
  IF p_record->>'direction' = 'NO TRADE' AND v_recommended_status NOT IN ('REJECTED', 'INSUFFICIENT EVIDENCE') THEN RAISE EXCEPTION 'NO TRADE outputs cannot be approved'; END IF;
  v_analysis_at := COALESCE(NULLIF(p_record->>'analysisAt', '')::timestamptz, now());
  v_market_ref := COALESCE(p_record->'marketDataRef', '{}'::jsonb);
  v_validation_ref := COALESCE(p_record->'validationRef', '{}'::jsonb);
  INSERT INTO public.signal_idempotency_records (user_id, idempotency_key, entity_kind, expires_at)
  VALUES (p_user_id, v_key, 'signal', now() + interval '30 days')
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING id INTO v_idempotency_id;
  IF v_idempotency_id IS NULL THEN
    SELECT entity_id INTO v_existing_id FROM public.signal_idempotency_records WHERE user_id = p_user_id AND idempotency_key = v_key;
    SELECT current_status INTO v_existing_status FROM public.signal_records WHERE id = v_existing_id AND user_id = p_user_id;
    RETURN jsonb_build_object('created', false, 'id', v_existing_id, 'currentStatus', v_existing_status);
  END IF;
  INSERT INTO public.signal_records (
    user_id, dedupe_key, instrument, data_instrument, direction, reference_price, entry_zone, targets,
    invalidation_level, analytical_score, validation_status, validation_report_id, source, provenance,
    analysis_at, timeframe, market_regime, strategy_version, expires_at, payload
  ) VALUES (
    p_user_id, v_key, p_record->>'instrument', p_record->>'dataInstrument', p_record->>'direction',
    NULLIF(p_record->>'referencePrice', '')::numeric, p_record->'entryZone',
    COALESCE(p_record->'targets', '[]'::jsonb), NULLIF(p_record->>'invalidationLevel', '')::numeric,
    NULLIF(p_record->>'analyticalScore', '')::numeric, p_record->>'validationStatus',
    NULLIF(p_record->>'validationReportId', ''), p_record->>'source', p_record->>'provenance',
    v_analysis_at, COALESCE(NULLIF(p_record->>'timeframe', ''), 'multi-timeframe'),
    p_record->>'marketRegime', p_record->>'strategyVersion',
    NULLIF(p_record->>'expiresAt', '')::timestamptz, COALESCE(p_record->'payload', '{}'::jsonb)
  ) RETURNING id INTO v_signal_id;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (p_user_id, v_signal_id, NULL, 'DETECTED', 'A signal analysis candidate was recorded.', 'candidate_created', v_market_ref, v_validation_ref);
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (p_user_id, v_signal_id, 'DETECTED', 'UNDER_VALIDATION', 'Candidate entered the independent validation stage.', 'validation_started', v_market_ref, v_validation_ref);
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (p_user_id, v_signal_id, 'UNDER_VALIDATION', v_recommended_status, COALESCE(p_record->>'validationStatus', 'Validation completed.'), 'validation_completed', v_market_ref, v_validation_ref);
  v_final_status := v_recommended_status;
  IF v_recommended_status IN ('APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED') AND p_record->>'direction' IN ('LONG', 'SHORT') THEN
    INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
    VALUES (p_user_id, v_signal_id, v_recommended_status, 'ACTIVE', 'The analytical output is eligible for monitoring.', 'monitoring_started', v_market_ref, v_validation_ref);
    v_final_status := 'ACTIVE';
  END IF;
  UPDATE public.signal_records SET current_status = v_final_status, updated_at = now() WHERE id = v_signal_id AND user_id = p_user_id;
  UPDATE public.signal_idempotency_records SET entity_id = v_signal_id WHERE id = v_idempotency_id;
  RETURN jsonb_build_object('created', true, 'id', v_signal_id, 'currentStatus', v_final_status);
END;
$$;
REVOKE ALL ON FUNCTION public.create_signal_record_secure(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_signal_record_secure(uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.transition_signal_secure(p_user_id uuid, p_signal_id uuid, p_new_status text, p_reason text, p_triggering_event text, p_market_data_ref jsonb DEFAULT '{}'::jsonb, p_validation_ref jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_signal public.signal_records%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'User identity is required'; END IF;
  SELECT * INTO v_signal FROM public.signal_records WHERE id = p_signal_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Signal not found or not owned by this account'; END IF;
  IF p_new_status = v_signal.current_status THEN RETURN jsonb_build_object('changed', false, 'status', v_signal.current_status); END IF;
  IF NOT (
    (v_signal.current_status = 'APPROVED_FOR_ANALYTICAL_DISPLAY' AND p_new_status IN ('ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED')) OR
    (v_signal.current_status = 'CONDITIONALLY_APPROVED' AND p_new_status IN ('ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED')) OR
    (v_signal.current_status = 'ACTIVE' AND p_new_status IN ('UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED')) OR
    (v_signal.current_status = 'UPDATED' AND p_new_status IN ('ACTIVE', 'INVALIDATED', 'EXPIRED', 'CANCELLED'))
  ) THEN RAISE EXCEPTION 'Illegal signal lifecycle transition: % to %', v_signal.current_status, p_new_status; END IF;
  IF v_signal.expires_at IS NOT NULL AND v_signal.expires_at <= now() AND p_new_status NOT IN ('EXPIRED', 'INVALIDATED', 'CANCELLED') THEN RAISE EXCEPTION 'Expired signals cannot return to an active state'; END IF;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (p_user_id, p_signal_id, v_signal.current_status, p_new_status, COALESCE(p_reason, ''), COALESCE(p_triggering_event, 'status_change'), COALESCE(p_market_data_ref, '{}'::jsonb), COALESCE(p_validation_ref, '{}'::jsonb));
  UPDATE public.signal_records SET current_status = p_new_status, updated_at = now() WHERE id = p_signal_id AND user_id = p_user_id;
  RETURN jsonb_build_object('changed', true, 'previousStatus', v_signal.current_status, 'status', p_new_status);
END;
$$;
REVOKE ALL ON FUNCTION public.transition_signal_secure(uuid, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_signal_secure(uuid, uuid, text, text, text, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.record_signal_monitoring_update_secure(p_user_id uuid, p_signal_id uuid, p_monitoring_key text, p_reason text, p_triggering_event text, p_market_data_ref jsonb DEFAULT '{}'::jsonb, p_validation_ref jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_signal public.signal_records%ROWTYPE;
  v_inserted integer;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'User identity is required'; END IF;
  IF p_monitoring_key IS NULL OR length(p_monitoring_key) < 1 OR length(p_monitoring_key) > 512 THEN RAISE EXCEPTION 'Invalid monitoring idempotency key'; END IF;
  SELECT * INTO v_signal FROM public.signal_records WHERE id = p_signal_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Signal not found or not owned by this account'; END IF;
  IF v_signal.current_status NOT IN ('ACTIVE', 'UPDATED') THEN RAISE EXCEPTION 'Only active signals can receive monitoring updates'; END IF;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, monitoring_key, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (p_user_id, p_signal_id, v_signal.current_status, 'UPDATED', p_monitoring_key, COALESCE(p_reason, ''), COALESCE(p_triggering_event, 'market_monitor_update'), COALESCE(p_market_data_ref, '{}'::jsonb), COALESCE(p_validation_ref, '{}'::jsonb))
  ON CONFLICT (user_id, signal_id, monitoring_key) WHERE monitoring_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN RETURN jsonb_build_object('updated', false, 'duplicate', true, 'status', v_signal.current_status); END IF;
  UPDATE public.signal_records SET current_status = 'UPDATED', updated_at = now() WHERE id = p_signal_id AND user_id = p_user_id;
  RETURN jsonb_build_object('updated', true, 'previousStatus', v_signal.current_status, 'status', 'UPDATED');
END;
$$;
REVOKE ALL ON FUNCTION public.record_signal_monitoring_update_secure(uuid, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_signal_monitoring_update_secure(uuid, uuid, text, text, text, jsonb, jsonb) TO service_role;