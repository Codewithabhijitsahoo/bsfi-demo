
CREATE TABLE public.bfsi_prompts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_input TEXT NOT NULL,
  report_type TEXT NOT NULL,
  output_format TEXT NOT NULL,
  role TEXT NOT NULL,
  context TEXT NOT NULL,
  task TEXT NOT NULL,
  required_sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  tone TEXT NOT NULL,
  final_prompt TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.bfsi_prompts TO anon, authenticated;
GRANT ALL ON public.bfsi_prompts TO service_role;

ALTER TABLE public.bfsi_prompts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view prompts"
  ON public.bfsi_prompts FOR SELECT
  USING (true);

CREATE POLICY "Anyone can create prompts"
  ON public.bfsi_prompts FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Anyone can delete prompts"
  ON public.bfsi_prompts FOR DELETE
  USING (true);

CREATE INDEX bfsi_prompts_created_at_idx ON public.bfsi_prompts (created_at DESC);
