CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_roles_read_own ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE TABLE public.email_otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(email)),
  purpose text NOT NULL CHECK (purpose IN ('signup', 'account_id_recovery', 'password_reset')),
  code_hash text,
  deliverable boolean NOT NULL DEFAULT true,
  requester_hash text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_otp_challenges_lookup ON public.email_otp_challenges (email, purpose, created_at DESC);
CREATE INDEX email_otp_challenges_requester ON public.email_otp_challenges (requester_hash, created_at DESC);
GRANT ALL ON public.email_otp_challenges TO service_role;
ALTER TABLE public.email_otp_challenges ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  email text NOT NULL CHECK (email = lower(email)),
  purpose text NOT NULL CHECK (purpose IN ('signup', 'account_id_recovery', 'password_reset')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.email_verification_tokens TO service_role;
ALTER TABLE public.email_verification_tokens ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  template_key text NOT NULL,
  template_version integer NOT NULL,
  user_id uuid,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  retryable boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENDING', 'SENT', 'FAILED')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  gmail_message_id text,
  queued_at timestamptz NOT NULL DEFAULT now(),
  sending_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz,
  next_attempt_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_outbox_user ON public.email_outbox (user_id, queued_at DESC);
CREATE INDEX email_outbox_pending ON public.email_outbox (status, next_attempt_at);
GRANT SELECT ON public.email_outbox TO authenticated;
GRANT ALL ON public.email_outbox TO service_role;
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY email_outbox_read_own ON public.email_outbox FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.email_notification_preferences (
  user_id uuid PRIMARY KEY,
  wallet_updates boolean NOT NULL DEFAULT true,
  settings_updates boolean NOT NULL DEFAULT true,
  outcome_confirmations boolean NOT NULL DEFAULT true,
  wallet_activity boolean NOT NULL DEFAULT false,
  export_notifications boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.email_notification_preferences TO authenticated;
GRANT ALL ON public.email_notification_preferences TO service_role;
ALTER TABLE public.email_notification_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY email_prefs_read_own ON public.email_notification_preferences FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY email_prefs_insert_own ON public.email_notification_preferences FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY email_prefs_update_own ON public.email_notification_preferences FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.find_auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(p_email) LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.find_auth_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_auth_user_id_by_email(text) TO service_role;

CREATE OR REPLACE FUNCTION public.consume_email_verification_token(p_token_hash text, p_purpose text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_email text;
BEGIN
  UPDATE public.email_verification_tokens
     SET used_at = now()
   WHERE token_hash = p_token_hash
     AND purpose = p_purpose
     AND used_at IS NULL
     AND expires_at > now()
  RETURNING email INTO v_email;
  RETURN v_email;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_email_verification_token(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_email_verification_token(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_email_outbox(p_id uuid)
RETURNS SETOF public.email_outbox
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.email_outbox
     SET status = 'SENDING', sending_at = now(), attempts = attempts + 1, updated_at = now()
   WHERE id = p_id AND status IN ('QUEUED', 'FAILED')
  RETURNING *
$$;
REVOKE ALL ON FUNCTION public.claim_email_outbox(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_outbox(uuid) TO service_role;