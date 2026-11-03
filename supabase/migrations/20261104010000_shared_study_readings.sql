-- Retain researcher-provided common readings and approve their fixed quizzes once.
-- Existing quiz-only entries stay drafts until a researcher supplies a matching reading.
BEGIN;
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS source_excerpt TEXT;
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS reading_format TEXT NOT NULL DEFAULT 'paste';
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS reviewer_id TEXT REFERENCES public.users(id);
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS reviewed_at TEXT;
-- Prior library versions were immutable, including quizzes already exported.
ALTER TABLE public.study_quiz_library ADD COLUMN IF NOT EXISTS content_locked INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS study_quiz_library_source_status ON public.study_quiz_library(source_hash,status);
COMMIT;
