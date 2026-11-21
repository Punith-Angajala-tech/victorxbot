CREATE TABLE public.signal_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  dedupe_key text NOT NULL,
  instrument text NOT NULL,
  data_instrument text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('LONG', 'SHORT', 'NO TRADE')),
  reference_price numeric,
  entry_zone jsonb,
  targets jsonb NOT NULL DEFAULT '[]'::jsonb,
  invalidation_level numeric,
  analytical_score numeric NOT NULL CHECK (analytical_score BETWEEN 0 AND 100),
  validation_status text NOT NULL,
  validation_report_id text,
  source text NOT NULL,
  provenance text NOT NULL CHECK (provenance IN ('live', 'historical', 'sample', 'simulated')),
  analysis_at timestamptz NOT NULL,
  timeframe text NOT NULL DEFAULT 'multi-timeframe',
  market_regime text NOT NULL,
  strategy_version text NOT NULL,
  expires_at timestamptz,
  current_status text NOT NULL DEFAULT 'DETECTED' CHECK (current_status IN ('DETECTED', 'UNDER_VALIDATION', 'APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED', 'ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'REJECTED', 'CANCELLED', 'INSUFFICIENT EVIDENCE')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key),
  CHECK (expires_at IS NULL OR expires_at > analysis_at)
);
GRANT SELECT ON public.signal_records TO authenticated;
GRANT ALL ON public.signal_records TO service_role;
ALTER TABLE public.signal_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_records_read_own ON public.signal_records FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE INDEX signal_records_user_created_idx ON public.signal_records (user_id, created_at DESC);
CREATE INDEX signal_records_user_status_idx ON public.signal_records (user_id, current_status);

CREATE TABLE public.signal_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  signal_id uuid NOT NULL REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('DETECTED', 'UNDER_VALIDATION', 'APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED', 'ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'REJECTED', 'CANCELLED', 'INSUFFICIENT EVIDENCE')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  triggering_event text NOT NULL,
  market_data_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  validation_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.signal_lifecycle_events TO authenticated;
GRANT ALL ON public.signal_lifecycle_events TO service_role;
ALTER TABLE public.signal_lifecycle_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_lifecycle_events_read_own ON public.signal_lifecycle_events FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE INDEX signal_lifecycle_events_signal_time_idx ON public.signal_lifecycle_events (user_id, signal_id, occurred_at DESC);

CREATE TABLE public.pipeline_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  execution_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'paused')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  dependency_status jsonb NOT NULL DEFAULT '{}'::jsonb,
  stage_results jsonb NOT NULL DEFAULT '[]'::jsonb,
  failure_reasons text[] NOT NULL DEFAULT ARRAY[]::text[],
  retry_eligible boolean NOT NULL DEFAULT false,
  data_provenance text NOT NULL CHECK (data_provenance IN ('live', 'historical', 'sample', 'simulated')),
  config_version text NOT NULL,
  result_signal_id uuid REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, execution_key)
);
GRANT SELECT ON public.pipeline_executions TO authenticated;
GRANT ALL ON public.pipeline_executions TO service_role;
ALTER TABLE public.pipeline_executions ENABLE ROW LEVEL SECURITY;
CREATE POLICY pipeline_executions_read_own ON public.pipeline_executions FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE INDEX pipeline_executions_user_started_idx ON public.pipeline_executions (user_id, started_at DESC);
CREATE UNIQUE INDEX pipeline_one_running_per_user_idx ON public.pipeline_executions (user_id) WHERE status = 'running';

CREATE TABLE public.analysis_schedule_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  execution_id uuid REFERENCES public.pipeline_executions(id) ON DELETE RESTRICT,
  trigger_kind text NOT NULL CHECK (trigger_kind IN ('manual', 'scheduled', 'market_event', 'recovery')),
  status text NOT NULL CHECK (status IN ('started', 'completed', 'skipped', 'failed', 'paused')),
  scheduled_for timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  missed_intervals integer NOT NULL DEFAULT 0 CHECK (missed_intervals >= 0),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.analysis_schedule_runs TO authenticated;
GRANT ALL ON public.analysis_schedule_runs TO service_role;
ALTER TABLE public.analysis_schedule_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY analysis_schedule_runs_read_own ON public.analysis_schedule_runs FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY analysis_schedule_runs_insert_own ON public.analysis_schedule_runs FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE INDEX analysis_schedule_runs_user_started_idx ON public.analysis_schedule_runs (user_id, started_at DESC);

CREATE TABLE public.signal_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  signal_id uuid REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  event_id text NOT NULL,
  notification_type text NOT NULL,
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  title text NOT NULL,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id)
);
GRANT SELECT, INSERT ON public.signal_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.signal_notifications TO authenticated;
GRANT ALL ON public.signal_notifications TO service_role;
ALTER TABLE public.signal_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_notifications_read_own ON public.signal_notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY signal_notifications_insert_own ON public.signal_notifications FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY signal_notifications_update_read_own ON public.signal_notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX signal_notifications_user_created_idx ON public.signal_notifications (user_id, created_at DESC);

CREATE TABLE public.signal_monitoring_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  signal_id uuid NOT NULL REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  captured_at timestamptz NOT NULL DEFAULT now(),
  reference_price numeric,
  data_fresh boolean NOT NULL,
  monitor_state text NOT NULL CHECK (monitor_state IN ('available', 'degraded', 'unavailable')),
  detected_condition text,
  market_data_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.signal_monitoring_snapshots TO authenticated;
GRANT ALL ON public.signal_monitoring_snapshots TO service_role;
ALTER TABLE public.signal_monitoring_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_monitoring_snapshots_read_own ON public.signal_monitoring_snapshots FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY signal_monitoring_snapshots_insert_own ON public.signal_monitoring_snapshots FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE INDEX signal_monitoring_snapshots_signal_time_idx ON public.signal_monitoring_snapshots (user_id, signal_id, captured_at DESC);

CREATE TABLE public.scheduler_state (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  interval_seconds integer NOT NULL DEFAULT 300 CHECK (interval_seconds BETWEEN 60 AND 3600),
  cooldown_seconds integer NOT NULL DEFAULT 300 CHECK (cooldown_seconds BETWEEN 0 AND 7200),
  session_start_minute integer NOT NULL DEFAULT 1140 CHECK (session_start_minute BETWEEN 0 AND 1439),
  session_end_minute integer NOT NULL DEFAULT 1320 CHECK (session_end_minute BETWEEN 0 AND 1439 AND session_end_minute <> session_start_minute),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  outside_session_policy text NOT NULL DEFAULT 'monitor_only' CHECK (outside_session_policy IN ('monitor_only', 'pause')),
  last_analysis_at timestamptz,
  next_analysis_at timestamptz,
  scheduler_status text NOT NULL DEFAULT 'idle' CHECK (scheduler_status IN ('idle', 'scanning', 'analyzing', 'validating', 'completed', 'paused', 'error')),
  paused_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.scheduler_state TO authenticated;
GRANT ALL ON public.scheduler_state TO service_role;
ALTER TABLE public.scheduler_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY scheduler_state_owner ON public.scheduler_state FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE TABLE public.signal_idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  entity_kind text NOT NULL CHECK (entity_kind IN ('signal', 'pipeline')),
  entity_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);
GRANT ALL ON public.signal_idempotency_records TO service_role;
ALTER TABLE public.signal_idempotency_records ENABLE ROW LEVEL SECURITY;
CREATE INDEX signal_idempotency_expiry_idx ON public.signal_idempotency_records (expires_at) WHERE expires_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.begin_pipeline_execution(p_execution_key text, p_config_version text, p_data_provenance text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_execution_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_execution_key IS NULL OR length(p_execution_key) < 1 OR length(p_execution_key) > 512 THEN RAISE EXCEPTION 'Invalid execution key'; END IF;
  BEGIN
    INSERT INTO public.pipeline_executions (user_id, execution_key, status, data_provenance, config_version)
    VALUES (v_user_id, p_execution_key, 'running', p_data_provenance, p_config_version)
    RETURNING id INTO v_execution_id;
    RETURN jsonb_build_object('claimed', true, 'id', v_execution_id);
  EXCEPTION WHEN unique_violation THEN
    SELECT id INTO v_execution_id FROM public.pipeline_executions WHERE user_id = v_user_id AND execution_key = p_execution_key;
    RETURN jsonb_build_object('claimed', false, 'id', v_execution_id);
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_pipeline_execution(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_pipeline_execution(text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.finish_pipeline_execution(p_execution_id uuid, p_status text, p_dependency_status jsonb, p_stage_results jsonb, p_failure_reasons text[], p_retry_eligible boolean, p_result_signal_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_updated_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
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
  WHERE id = p_execution_id AND user_id = v_user_id AND status = 'running'
  RETURNING id INTO v_updated_id;
  IF v_updated_id IS NULL THEN RAISE EXCEPTION 'Pipeline run is missing, not owned by this account, or already finalized'; END IF;
  RETURN jsonb_build_object('finished', true, 'id', v_updated_id, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.finish_pipeline_execution(uuid, text, jsonb, jsonb, text[], boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_pipeline_execution(uuid, text, jsonb, jsonb, text[], boolean, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_signal_record(p_record jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_idempotency_id uuid;
  v_signal_id uuid;
  v_existing_id uuid;
  v_key text;
  v_analysis_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_key := p_record->>'idempotencyKey';
  IF v_key IS NULL OR length(v_key) < 1 OR length(v_key) > 512 THEN RAISE EXCEPTION 'Invalid signal idempotency key'; END IF;
  v_analysis_at := COALESCE(NULLIF(p_record->>'analysisAt', '')::timestamptz, now());
  INSERT INTO public.signal_idempotency_records (user_id, idempotency_key, entity_kind, expires_at)
  VALUES (v_user_id, v_key, 'signal', now() + interval '30 days')
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING id INTO v_idempotency_id;
  IF v_idempotency_id IS NULL THEN
    SELECT entity_id INTO v_existing_id FROM public.signal_idempotency_records WHERE user_id = v_user_id AND idempotency_key = v_key;
    RETURN jsonb_build_object('created', false, 'id', v_existing_id);
  END IF;
  INSERT INTO public.signal_records (
    user_id, dedupe_key, instrument, data_instrument, direction, reference_price, entry_zone, targets,
    invalidation_level, analytical_score, validation_status, validation_report_id, source, provenance,
    analysis_at, timeframe, market_regime, strategy_version, expires_at, payload
  ) VALUES (
    v_user_id, v_key, p_record->>'instrument', p_record->>'dataInstrument', p_record->>'direction',
    NULLIF(p_record->>'referencePrice', '')::numeric, p_record->'entryZone',
    COALESCE(p_record->'targets', '[]'::jsonb), NULLIF(p_record->>'invalidationLevel', '')::numeric,
    NULLIF(p_record->>'analyticalScore', '')::numeric, p_record->>'validationStatus',
    NULLIF(p_record->>'validationReportId', ''), p_record->>'source', p_record->>'provenance',
    v_analysis_at, COALESCE(NULLIF(p_record->>'timeframe', ''), 'multi-timeframe'),
    p_record->>'marketRegime', p_record->>'strategyVersion',
    NULLIF(p_record->>'expiresAt', '')::timestamptz, COALESCE(p_record->'payload', '{}'::jsonb)
  ) RETURNING id INTO v_signal_id;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (v_user_id, v_signal_id, NULL, 'DETECTED', 'A signal analysis candidate was recorded.', 'candidate_created', COALESCE(p_record->'marketDataRef', '{}'::jsonb), COALESCE(p_record->'validationRef', '{}'::jsonb));
  UPDATE public.signal_idempotency_records SET entity_id = v_signal_id WHERE id = v_idempotency_id;
  RETURN jsonb_build_object('created', true, 'id', v_signal_id);
END;
$$;
REVOKE ALL ON FUNCTION public.create_signal_record(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_signal_record(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.transition_signal(p_signal_id uuid, p_new_status text, p_reason text, p_triggering_event text, p_market_data_ref jsonb DEFAULT '{}'::jsonb, p_validation_ref jsonb DEFAULT '{}'::jsonb)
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
  IF p_new_status = v_signal.current_status THEN RETURN jsonb_build_object('changed', false, 'status', v_signal.current_status); END IF;
  IF NOT (
    (v_signal.current_status = 'DETECTED' AND p_new_status IN ('UNDER_VALIDATION', 'REJECTED', 'INSUFFICIENT EVIDENCE', 'CANCELLED')) OR
    (v_signal.current_status = 'UNDER_VALIDATION' AND p_new_status IN ('APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED', 'REJECTED', 'INSUFFICIENT EVIDENCE', 'CANCELLED')) OR
    (v_signal.current_status IN ('APPROVED_FOR_ANALYTICAL_DISPLAY', 'CONDITIONALLY_APPROVED') AND p_new_status IN ('ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED')) OR
    (v_signal.current_status = 'ACTIVE' AND p_new_status IN ('UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED')) OR
    (v_signal.current_status = 'UPDATED' AND p_new_status IN ('ACTIVE', 'UPDATED', 'INVALIDATED', 'EXPIRED', 'CANCELLED'))
  ) THEN RAISE EXCEPTION 'Illegal signal lifecycle transition: % to %', v_signal.current_status, p_new_status; END IF;
  IF v_signal.expires_at IS NOT NULL AND v_signal.expires_at <= now() AND p_new_status NOT IN ('EXPIRED', 'INVALIDATED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Expired signals cannot return to an active state';
  END IF;
  INSERT INTO public.signal_lifecycle_events (user_id, signal_id, previous_status, new_status, reason, triggering_event, market_data_ref, validation_ref)
  VALUES (v_user_id, p_signal_id, v_signal.current_status, p_new_status, COALESCE(p_reason, ''), COALESCE(p_triggering_event, 'status_change'), COALESCE(p_market_data_ref, '{}'::jsonb), COALESCE(p_validation_ref, '{}'::jsonb));
  UPDATE public.signal_records SET current_status = p_new_status, updated_at = now() WHERE id = p_signal_id AND user_id = v_user_id;
  RETURN jsonb_build_object('changed', true, 'previousStatus', v_signal.current_status, 'status', p_new_status);
END;
$$;
REVOKE ALL ON FUNCTION public.transition_signal(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_signal(uuid, text, text, text, jsonb, jsonb) TO authenticated, service_role;