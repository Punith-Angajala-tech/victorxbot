CREATE OR REPLACE FUNCTION public.save_account_configuration_json(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN RAISE EXCEPTION 'Account settings are required'; END IF;
  RETURN public.save_account_configuration(
    p_config->>'accountType',
    NULLIF(p_config->>'targetBalance', '')::numeric,
    NULLIF(p_config->>'referenceBalance', '')::numeric,
    NULLIF(p_config->>'riskRatio', '')::numeric,
    NULLIF(p_config->>'dailyTradeLimit', '')::integer,
    NULLIF(p_config->>'dailyProfitLimitUsd', '')::numeric,
    NULLIF(p_config->>'dailyProfitLimitPct', '')::numeric,
    NULLIF(p_config->>'dailyLossLimitUsd', '')::numeric,
    NULLIF(p_config->>'dailyLossLimitPct', '')::numeric
  );
END;
$$;
REVOKE ALL ON FUNCTION public.save_account_configuration_json(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_account_configuration_json(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_account_configuration_json(jsonb) TO authenticated, service_role;