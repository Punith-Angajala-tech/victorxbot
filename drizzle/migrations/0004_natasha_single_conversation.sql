CREATE TABLE public.natasha_conversations (
  user_id uuid PRIMARY KEY,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.natasha_conversations TO authenticated;
GRANT ALL ON public.natasha_conversations TO service_role;
ALTER TABLE public.natasha_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY natasha_conversations_read_own ON public.natasha_conversations FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY natasha_conversations_insert_own ON public.natasha_conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY natasha_conversations_update_own ON public.natasha_conversations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);