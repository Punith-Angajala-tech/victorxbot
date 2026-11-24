CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_read_own ON public.profiles FOR SELECT TO authenticated USING (user_id = auth.uid());

INSERT INTO public.profiles (user_id, account_id)
SELECT id, 'VX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14))
FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.provision_victorx_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, account_id)
  VALUES (NEW.id, 'VX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14)))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER on_auth_user_created_victorx_profile
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.provision_victorx_profile();

CREATE TABLE public.account_configurations (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  account_type text NOT NULL CHECK (account_type IN ('funded', 'real')),
  target_balance numeric(18,2),
  reference_balance numeric(18,2),
  risk_ratio numeric(12,6) NOT NULL CHECK (risk_ratio > 0),
  daily_trade_limit integer,
  daily_profit_limit_usd numeric(18,2),
  daily_profit_limit_pct numeric(9,4),
  daily_loss_limit_usd numeric(18,2),
  daily_loss_limit_pct numeric(9,4),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_configurations_limits_nonnegative CHECK (
    (daily_trade_limit IS NULL OR daily_trade_limit >= 0) AND
    (daily_profit_limit_usd IS NULL OR daily_profit_limit_usd >= 0) AND
    (daily_profit_limit_pct IS NULL OR daily_profit_limit_pct >= 0) AND
    (daily_loss_limit_usd IS NULL OR daily_loss_limit_usd >= 0) AND
    (daily_loss_limit_pct IS NULL OR daily_loss_limit_pct >= 0)
  ),
  CONSTRAINT account_configurations_profile_shape CHECK (
    (account_type = 'funded' AND target_balance IS NOT NULL AND target_balance > 0 AND reference_balance IS NULL AND daily_trade_limit IS NOT NULL AND daily_profit_limit_usd IS NOT NULL AND daily_profit_limit_pct IS NOT NULL AND daily_loss_limit_usd IS NOT NULL AND daily_loss_limit_pct IS NOT NULL)
    OR
    (account_type = 'real' AND target_balance IS NULL AND reference_balance IS NOT NULL AND reference_balance > 0 AND daily_trade_limit IS NULL AND daily_profit_limit_usd IS NOT NULL AND daily_profit_limit_pct IS NULL AND daily_loss_limit_usd IS NOT NULL AND daily_loss_limit_pct IS NULL)
  )
);
GRANT SELECT ON public.account_configurations TO authenticated;
GRANT ALL ON public.account_configurations TO service_role;
ALTER TABLE public.account_configurations ENABLE ROW LEVEL SECURITY;
CREATE POLICY account_configurations_read_own ON public.account_configurations FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.account_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  account_type text NOT NULL CHECK (account_type IN ('funded', 'real')),
  starting_balance numeric(18,2) NOT NULL CHECK (starting_balance > 0),
  current_balance numeric(18,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.account_wallets TO authenticated;
GRANT ALL ON public.account_wallets TO service_role;
ALTER TABLE public.account_wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY account_wallets_read_own ON public.account_wallets FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.user_signal_actions (
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  signal_id uuid NOT NULL REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('TAKEN', 'SKIPPED')),
  selected_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, signal_id)
);
GRANT SELECT ON public.user_signal_actions TO authenticated;
GRANT ALL ON public.user_signal_actions TO service_role;
ALTER TABLE public.user_signal_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_signal_actions_read_own ON public.user_signal_actions FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.signal_outcomes (
  user_id uuid NOT NULL,
  signal_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('WIN', 'LOSS', 'BREAKEVEN', 'UNRESOLVED')),
  simulated_pnl numeric(18,2) NOT NULL DEFAULT 0,
  tp1_hit boolean,
  tp2_hit boolean,
  sl_hit boolean,
  outcome_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, signal_id),
  FOREIGN KEY (user_id, signal_id) REFERENCES public.user_signal_actions(user_id, signal_id) ON DELETE RESTRICT,
  CONSTRAINT signal_outcomes_pnl_matches_type CHECK (
    (outcome = 'WIN' AND simulated_pnl > 0) OR
    (outcome = 'LOSS' AND simulated_pnl < 0) OR
    (outcome IN ('BREAKEVEN', 'UNRESOLVED') AND simulated_pnl = 0)
  )
);
GRANT SELECT ON public.signal_outcomes TO authenticated;
GRANT ALL ON public.signal_outcomes TO service_role;
ALTER TABLE public.signal_outcomes ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_outcomes_read_own ON public.signal_outcomes FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.signal_outcome_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  signal_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  event_type text NOT NULL CHECK (event_type IN ('recorded', 'resolved', 'amended')),
  previous_outcome jsonb,
  new_outcome jsonb NOT NULL,
  amendment_reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, signal_id, revision),
  FOREIGN KEY (user_id, signal_id) REFERENCES public.signal_outcomes(user_id, signal_id) ON DELETE RESTRICT
);
GRANT SELECT ON public.signal_outcome_events TO authenticated;
GRANT ALL ON public.signal_outcome_events TO service_role;
ALTER TABLE public.signal_outcome_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY signal_outcome_events_read_own ON public.signal_outcome_events FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.wallet_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  signal_id uuid REFERENCES public.signal_records(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  entry_kind text NOT NULL CHECK (entry_kind IN ('opening_balance', 'outcome', 'amendment')),
  previous_balance numeric(18,2) NOT NULL,
  recorded_pnl numeric(18,2) NOT NULL,
  new_balance numeric(18,2) NOT NULL,
  outcome_status text NOT NULL CHECK (outcome_status IN ('INITIALIZED', 'WIN', 'LOSS', 'BREAKEVEN', 'AMENDMENT')),
  calculation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key),
  CHECK (new_balance = previous_balance + recorded_pnl)
);
GRANT SELECT ON public.wallet_ledger TO authenticated;
GRANT ALL ON public.wallet_ledger TO service_role;
ALTER TABLE public.wallet_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY wallet_ledger_read_own ON public.wallet_ledger FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE INDEX wallet_ledger_user_created_idx ON public.wallet_ledger (user_id, created_at DESC);
CREATE INDEX signal_outcome_events_user_signal_idx ON public.signal_outcome_events (user_id, signal_id, occurred_at DESC);
CREATE INDEX user_signal_actions_user_selected_idx ON public.user_signal_actions (user_id, selected_at DESC);

CREATE OR REPLACE FUNCTION public.save_account_configuration(
  p_account_type text,
  p_target_balance numeric,
  p_reference_balance numeric,
  p_risk_ratio numeric,
  p_daily_trade_limit integer,
  p_daily_profit_limit_usd numeric,
  p_daily_profit_limit_pct numeric,
  p_daily_loss_limit_usd numeric,
  p_daily_loss_limit_pct numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_starting_balance numeric(18,2);
  v_existing public.account_configurations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_risk_ratio IS NULL OR p_risk_ratio <= 0 THEN RAISE EXCEPTION 'Risk ratio must be greater than zero'; END IF;
  IF p_account_type = 'funded' THEN
    IF p_target_balance IS NULL OR p_target_balance <= 0 OR p_reference_balance IS NOT NULL OR p_daily_trade_limit IS NULL OR p_daily_profit_limit_usd IS NULL OR p_daily_profit_limit_pct IS NULL OR p_daily_loss_limit_usd IS NULL OR p_daily_loss_limit_pct IS NULL THEN RAISE EXCEPTION 'Funded account settings are incomplete'; END IF;
    v_starting_balance := round(p_target_balance, 2);
  ELSIF p_account_type = 'real' THEN
    IF p_reference_balance IS NULL OR p_reference_balance <= 0 OR p_target_balance IS NOT NULL OR p_daily_trade_limit IS NOT NULL OR p_daily_profit_limit_usd IS NULL OR p_daily_profit_limit_pct IS NOT NULL OR p_daily_loss_limit_usd IS NULL OR p_daily_loss_limit_pct IS NOT NULL THEN RAISE EXCEPTION 'Real account settings are incomplete'; END IF;
    v_starting_balance := round(p_reference_balance, 2);
  ELSE
    RAISE EXCEPTION 'Invalid account profile';
  END IF;
  IF COALESCE(p_daily_trade_limit, 0) < 0 OR COALESCE(p_daily_profit_limit_usd, 0) < 0 OR COALESCE(p_daily_profit_limit_pct, 0) < 0 OR COALESCE(p_daily_loss_limit_usd, 0) < 0 OR COALESCE(p_daily_loss_limit_pct, 0) < 0 THEN RAISE EXCEPTION 'Limits cannot be negative'; END IF;

  SELECT * INTO v_existing FROM public.account_configurations WHERE user_id = v_user_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.account_type <> p_account_type OR v_existing.target_balance IS DISTINCT FROM p_target_balance OR v_existing.reference_balance IS DISTINCT FROM p_reference_balance THEN RAISE EXCEPTION 'Account type and starting balance are fixed after setup'; END IF;
    UPDATE public.account_configurations SET risk_ratio = p_risk_ratio, daily_trade_limit = p_daily_trade_limit, daily_profit_limit_usd = p_daily_profit_limit_usd, daily_profit_limit_pct = p_daily_profit_limit_pct, daily_loss_limit_usd = p_daily_loss_limit_usd, daily_loss_limit_pct = p_daily_loss_limit_pct, updated_at = now() WHERE user_id = v_user_id;
    RETURN jsonb_build_object('saved', true, 'created', false);
  END IF;

  INSERT INTO public.account_configurations (user_id, account_type, target_balance, reference_balance, risk_ratio, daily_trade_limit, daily_profit_limit_usd, daily_profit_limit_pct, daily_loss_limit_usd, daily_loss_limit_pct)
  VALUES (v_user_id, p_account_type, p_target_balance, p_reference_balance, p_risk_ratio, p_daily_trade_limit, p_daily_profit_limit_usd, p_daily_profit_limit_pct, p_daily_loss_limit_usd, p_daily_loss_limit_pct);
  INSERT INTO public.account_wallets (user_id, account_type, starting_balance, current_balance)
  VALUES (v_user_id, p_account_type, v_starting_balance, v_starting_balance);
  INSERT INTO public.wallet_ledger (user_id, idempotency_key, entry_kind, previous_balance, recorded_pnl, new_balance, outcome_status, calculation_details)
  VALUES (v_user_id, 'opening:' || v_user_id::text, 'opening_balance', v_starting_balance, 0, v_starting_balance, 'INITIALIZED', jsonb_build_object('source', 'configured_simulated_starting_balance', 'startingBalance', v_starting_balance));
  RETURN jsonb_build_object('saved', true, 'created', true);
END;
$$;
REVOKE ALL ON FUNCTION public.save_account_configuration(text, numeric, numeric, numeric, integer, numeric, numeric, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_account_configuration(text, numeric, numeric, numeric, integer, numeric, numeric, numeric, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_account_configuration(text, numeric, numeric, numeric, integer, numeric, numeric, numeric, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_user_signal_action(p_signal_id uuid, p_action text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_signal public.signal_records%ROWTYPE;
  v_action public.user_signal_actions%ROWTYPE;
  v_inserted integer;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_action NOT IN ('TAKEN', 'SKIPPED') THEN RAISE EXCEPTION 'Invalid signal action'; END IF;
  SELECT * INTO v_signal FROM public.signal_records WHERE id = p_signal_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND OR v_signal.direction NOT IN ('LONG', 'SHORT') THEN RAISE EXCEPTION 'Signal not found or unavailable'; END IF;
  IF v_signal.current_status NOT IN ('ACTIVE', 'UPDATED') OR (v_signal.expires_at IS NOT NULL AND v_signal.expires_at <= now()) THEN RAISE EXCEPTION 'Only current, unexpired signals can be selected'; END IF;
  INSERT INTO public.user_signal_actions (user_id, signal_id, action)
  VALUES (v_user_id, p_signal_id, p_action)
  ON CONFLICT (user_id, signal_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  SELECT * INTO v_action FROM public.user_signal_actions WHERE user_id = v_user_id AND signal_id = p_signal_id;
  RETURN jsonb_build_object('recorded', v_inserted = 1, 'action', v_action.action, 'selectedAt', v_action.selected_at, 'duplicate', v_inserted = 0);
END;
$$;
REVOKE ALL ON FUNCTION public.record_user_signal_action(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_user_signal_action(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_user_signal_action(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_signal_outcome(
  p_signal_id uuid,
  p_outcome text,
  p_simulated_pnl numeric,
  p_tp1_hit boolean,
  p_tp2_hit boolean,
  p_sl_hit boolean,
  p_outcome_at timestamptz,
  p_notes text,
  p_amendment_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_action text;
  v_existing public.signal_outcomes%ROWTYPE;
  v_wallet public.account_wallets%ROWTYPE;
  v_revision integer;
  v_previous_pnl numeric(18,2) := 0;
  v_delta numeric(18,2);
  v_new_balance numeric(18,2);
  v_event_type text;
  v_entry_kind text;
  v_outcome jsonb;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_outcome NOT IN ('WIN', 'LOSS', 'BREAKEVEN', 'UNRESOLVED') THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
  IF p_simulated_pnl IS NULL OR p_outcome_at IS NULL THEN RAISE EXCEPTION 'Outcome amount and time are required'; END IF;
  IF p_outcome = 'WIN' AND (p_simulated_pnl <= 0 OR p_tp1_hit IS NULL OR p_tp2_hit IS NULL) THEN RAISE EXCEPTION 'Wins require a positive simulated profit and explicit TP1/TP2 answers'; END IF;
  IF p_outcome = 'LOSS' AND (p_simulated_pnl >= 0 OR p_sl_hit IS NULL) THEN RAISE EXCEPTION 'Losses require a negative simulated P/L and an explicit stop-loss answer'; END IF;
  IF p_outcome IN ('BREAKEVEN', 'UNRESOLVED') AND p_simulated_pnl <> 0 THEN RAISE EXCEPTION 'Breakeven and unresolved outcomes must not change the simulated balance'; END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 1000 THEN RAISE EXCEPTION 'Notes are too long'; END IF;
  IF p_amendment_reason IS NOT NULL AND (length(btrim(p_amendment_reason)) < 3 OR length(p_amendment_reason) > 500) THEN RAISE EXCEPTION 'An amendment reason is required'; END IF;

  SELECT action INTO v_action FROM public.user_signal_actions WHERE user_id = v_user_id AND signal_id = p_signal_id FOR UPDATE;
  IF v_action IS DISTINCT FROM 'TAKEN' THEN RAISE EXCEPTION 'Only signals marked TAKEN can have outcomes recorded'; END IF;
  SELECT * INTO v_wallet FROM public.account_wallets WHERE user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete account setup before recording outcomes'; END IF;
  SELECT * INTO v_existing FROM public.signal_outcomes WHERE user_id = v_user_id AND signal_id = p_signal_id FOR UPDATE;
  IF p_amendment_reason IS NOT NULL AND NOT FOUND THEN RAISE EXCEPTION 'There is no existing outcome to amend'; END IF;

  IF FOUND THEN
    v_previous_pnl := v_existing.simulated_pnl;
    IF v_existing.outcome = p_outcome AND v_existing.simulated_pnl = p_simulated_pnl AND v_existing.tp1_hit IS NOT DISTINCT FROM p_tp1_hit AND v_existing.tp2_hit IS NOT DISTINCT FROM p_tp2_hit AND v_existing.sl_hit IS NOT DISTINCT FROM p_sl_hit AND v_existing.outcome_at = p_outcome_at AND v_existing.notes IS NOT DISTINCT FROM p_notes THEN
      RETURN jsonb_build_object('recorded', false, 'duplicate', true, 'revision', v_existing.revision, 'outcome', v_existing.outcome);
    END IF;
    IF v_existing.outcome <> 'UNRESOLVED' AND p_amendment_reason IS NULL THEN RAISE EXCEPTION 'An outcome already exists; provide an amendment reason to correct it'; END IF;
    v_revision := v_existing.revision + 1;
    v_event_type := CASE WHEN p_amendment_reason IS NOT NULL OR v_existing.outcome <> 'UNRESOLVED' THEN 'amended' ELSE 'resolved' END;
    UPDATE public.signal_outcomes SET outcome = p_outcome, simulated_pnl = p_simulated_pnl, tp1_hit = p_tp1_hit, tp2_hit = p_tp2_hit, sl_hit = p_sl_hit, outcome_at = p_outcome_at, notes = p_notes, revision = v_revision, updated_at = now() WHERE user_id = v_user_id AND signal_id = p_signal_id;
  ELSE
    v_revision := 1;
    v_event_type := 'recorded';
    INSERT INTO public.signal_outcomes (user_id, signal_id, outcome, simulated_pnl, tp1_hit, tp2_hit, sl_hit, outcome_at, notes, revision)
    VALUES (v_user_id, p_signal_id, p_outcome, p_simulated_pnl, p_tp1_hit, p_tp2_hit, p_sl_hit, p_outcome_at, p_notes, v_revision);
  END IF;

  v_outcome := jsonb_build_object('outcome', p_outcome, 'simulatedPnl', p_simulated_pnl, 'tp1Hit', p_tp1_hit, 'tp2Hit', p_tp2_hit, 'slHit', p_sl_hit, 'outcomeAt', p_outcome_at, 'notes', p_notes);
  INSERT INTO public.signal_outcome_events (user_id, signal_id, revision, event_type, previous_outcome, new_outcome, amendment_reason)
  VALUES (v_user_id, p_signal_id, v_revision, v_event_type, CASE WHEN v_existing.signal_id IS NOT NULL THEN jsonb_build_object('outcome', v_existing.outcome, 'simulatedPnl', v_existing.simulated_pnl, 'revision', v_existing.revision) ELSE NULL END, v_outcome, p_amendment_reason);

  v_delta := round(p_simulated_pnl - v_previous_pnl, 2);
  IF p_outcome <> 'UNRESOLVED' OR p_amendment_reason IS NOT NULL THEN
    v_new_balance := round(v_wallet.current_balance + v_delta, 2);
    v_entry_kind := CASE WHEN p_amendment_reason IS NOT NULL OR (v_existing.signal_id IS NOT NULL AND v_existing.outcome <> 'UNRESOLVED') THEN 'amendment' WHEN v_existing.signal_id IS NULL THEN 'outcome' ELSE 'outcome' END;
    INSERT INTO public.wallet_ledger (user_id, signal_id, idempotency_key, entry_kind, previous_balance, recorded_pnl, new_balance, outcome_status, calculation_details)
    VALUES (v_user_id, p_signal_id, 'outcome:' || p_signal_id::text || ':' || v_revision::text, v_entry_kind, v_wallet.current_balance, v_delta, v_new_balance, CASE WHEN v_entry_kind = 'amendment' THEN 'AMENDMENT' ELSE p_outcome END, jsonb_build_object('source', 'manually_recorded_simulation', 'outcome', p_outcome, 'previousOutcomePnl', v_previous_pnl, 'recordedPnlAdjustment', v_delta, 'previousBalance', v_wallet.current_balance, 'newBalance', v_new_balance, 'revision', v_revision, 'amendmentReason', p_amendment_reason, 'tp1Hit', p_tp1_hit, 'tp2Hit', p_tp2_hit, 'slHit', p_sl_hit));
    UPDATE public.account_wallets SET current_balance = v_new_balance, updated_at = now() WHERE user_id = v_user_id;
  END IF;
  RETURN jsonb_build_object('recorded', true, 'duplicate', false, 'revision', v_revision, 'outcome', p_outcome, 'walletUpdated', (p_outcome <> 'UNRESOLVED' OR p_amendment_reason IS NOT NULL));
END;
$$;
REVOKE ALL ON FUNCTION public.record_signal_outcome(uuid, text, numeric, boolean, boolean, boolean, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_signal_outcome(uuid, text, numeric, boolean, boolean, boolean, timestamptz, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_signal_outcome(uuid, text, numeric, boolean, boolean, boolean, timestamptz, text, text) TO authenticated, service_role;
