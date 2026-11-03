-- Preserve withdrawal history and isolate withdrawn sessions when participants rejoin.
BEGIN;
CREATE TABLE IF NOT EXISTS public.study_withdrawals (
  participant_id TEXT NOT NULL REFERENCES public.participants(id),
  withdrawn_at TEXT NOT NULL,
  PRIMARY KEY(participant_id, withdrawn_at)
);
ALTER TABLE public.study_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_withdrawals FROM anon, authenticated;
ALTER TABLE public.study_sessions ADD COLUMN IF NOT EXISTS withdrawn_at TEXT;
INSERT INTO public.study_withdrawals(participant_id, withdrawn_at)
  SELECT participant_id, withdrawn_at FROM public.study_enrollments WHERE withdrawn_at IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE public.study_sessions ss SET withdrawn_at=e.withdrawn_at
  FROM public.sessions s JOIN public.study_enrollments e ON e.participant_id=s.participant_id
  WHERE ss.session_id=s.id AND ss.withdrawn_at IS NULL AND e.withdrawn_at IS NOT NULL;
COMMIT;
