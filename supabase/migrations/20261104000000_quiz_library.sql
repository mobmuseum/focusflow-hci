-- Reusable researcher-owned materials. No participant links or full excerpts.
BEGIN;
CREATE TABLE IF NOT EXISTS public.study_quiz_library (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, source_hash TEXT NOT NULL,
  content TEXT NOT NULL, created_at TEXT NOT NULL
);
ALTER TABLE public.study_quiz_library ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_quiz_library FROM anon, authenticated;
-- Keep provenance after library deletion; approved copies remain independent.
ALTER TABLE public.study_quizzes ADD COLUMN IF NOT EXISTS library_id TEXT;
COMMIT;
