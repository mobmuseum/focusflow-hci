-- FocusFlow: run once in a NEW Supabase project's SQL Editor, as postgres.
-- App authentication is handled by FocusFlow, not Supabase Auth.
-- No browser/Data API roles can access these tables.
BEGIN;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT,
  display_name TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  condition TEXT NOT NULL CHECK(condition IN ('focusflow','baseline'))
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, format TEXT NOT NULL, paragraphs TEXT NOT NULL,
  character_count INTEGER NOT NULL, page_count INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner ON documents(user_id);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, participant_id TEXT NOT NULL REFERENCES participants(id),
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL, started_at TEXT NOT NULL, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, participant_id TEXT NOT NULL REFERENCES participants(id),
  session_id TEXT NOT NULL REFERENCES sessions(id), condition TEXT NOT NULL,
  type TEXT NOT NULL, payload TEXT NOT NULL, timestamp TEXT NOT NULL, received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reader_positions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  paragraph_index INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, document_id)
);
CREATE TABLE IF NOT EXISTS simplification_cache (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_hash TEXT NOT NULL, result TEXT NOT NULL, expires_at BIGINT NOT NULL,
  PRIMARY KEY(user_id, input_hash)
);
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL, key TEXT NOT NULL, window_start BIGINT NOT NULL,
  count INTEGER NOT NULL, PRIMARY KEY(bucket, key)
);
-- Includes all additive local migrations through SQLite schema version 3.
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, created_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual', version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), text TEXT NOT NULL,
  est_minutes INTEGER NOT NULL CHECK(est_minutes BETWEEN 5 AND 25), completed INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL, completed_at TEXT
);
CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(user_id);
CREATE INDEX IF NOT EXISTS subtasks_task ON subtasks(task_id, position);
CREATE TABLE IF NOT EXISTS task_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_goal INTEGER NOT NULL DEFAULT 5 CHECK(daily_goal BETWEEN 1 AND 50)
);
-- A step counts at most once per local day. Retain history if its task is edited.
CREATE TABLE IF NOT EXISTS step_completions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL, day TEXT NOT NULL, completed_at TEXT NOT NULL,
  PRIMARY KEY(user_id, step_id, day)
);
CREATE TABLE IF NOT EXISTS task_generation_cache (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_hash TEXT NOT NULL, result TEXT NOT NULL, expires_at BIGINT NOT NULL,
  PRIMARY KEY(user_id, input_hash)
);
CREATE TABLE IF NOT EXISTS task_timers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id), step_id TEXT NOT NULL REFERENCES subtasks(id),
  duration_ms BIGINT NOT NULL, remaining_ms BIGINT NOT NULL, started_at BIGINT,
  state TEXT NOT NULL CHECK(state IN ('running','paused','finished','idle')), version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS checkins (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id),
  mental_demand INTEGER, effort INTEGER, frustration INTEGER, fatigue INTEGER, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS summaries (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), document_id TEXT REFERENCES documents(id),
  position INTEGER NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL,
  input_hash TEXT, expires_at BIGINT
);
CREATE TABLE IF NOT EXISTS adaptive_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferences TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_roles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, granted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_config (
  id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, config TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_enrollments (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id), consent_version INTEGER NOT NULL,
  consent_snapshot TEXT NOT NULL, consented_at TEXT NOT NULL, assigned_condition TEXT,
  withdrawn_at TEXT, expires_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_sessions (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  condition TEXT NOT NULL CHECK(condition IN ('focusflow','baseline')),
  config_version INTEGER NOT NULL, task_id TEXT REFERENCES tasks(id),
  initial_steps TEXT NOT NULL, final_steps TEXT, status TEXT NOT NULL,
  tlx TEXT, quiz_id TEXT, quiz_answers TEXT, quiz_score INTEGER, quiz_skipped INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_study_session ON study_sessions(session_id) WHERE status IN ('active','assessment');
CREATE TABLE IF NOT EXISTS study_audit (
  id TEXT PRIMARY KEY, researcher_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, target_id TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_quizzes (
  id TEXT PRIMARY KEY, participant_id TEXT NOT NULL REFERENCES participants(id),
  document_id TEXT NOT NULL REFERENCES documents(id), source_hash TEXT NOT NULL,
  source_excerpt TEXT NOT NULL, content TEXT, status TEXT NOT NULL DEFAULT 'requested',
  version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, reviewed_at TEXT,
  reviewer_id TEXT REFERENCES users(id), expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS study_quizzes_owner ON study_quizzes(participant_id, document_id);

CREATE UNIQUE INDEX IF NOT EXISTS summaries_user_hash ON summaries(user_id,input_hash);
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.users FROM anon, authenticated;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.participants FROM anon, authenticated;
ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_sessions FROM anon, authenticated;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.documents FROM anon, authenticated;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sessions FROM anon, authenticated;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.events FROM anon, authenticated;
ALTER TABLE public.reader_positions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reader_positions FROM anon, authenticated;
ALTER TABLE public.simplification_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.simplification_cache FROM anon, authenticated;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limits FROM anon, authenticated;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tasks FROM anon, authenticated;
ALTER TABLE public.subtasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subtasks FROM anon, authenticated;
ALTER TABLE public.task_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.task_preferences FROM anon, authenticated;
ALTER TABLE public.step_completions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.step_completions FROM anon, authenticated;
ALTER TABLE public.task_generation_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.task_generation_cache FROM anon, authenticated;
ALTER TABLE public.task_timers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.task_timers FROM anon, authenticated;
ALTER TABLE public.checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkins FROM anon, authenticated;
ALTER TABLE public.summaries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.summaries FROM anon, authenticated;
ALTER TABLE public.adaptive_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.adaptive_preferences FROM anon, authenticated;
ALTER TABLE public.study_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_roles FROM anon, authenticated;
ALTER TABLE public.study_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_config FROM anon, authenticated;
ALTER TABLE public.study_enrollments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_enrollments FROM anon, authenticated;
ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_sessions FROM anon, authenticated;
ALTER TABLE public.study_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_audit FROM anon, authenticated;
ALTER TABLE public.study_quizzes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_quizzes FROM anon, authenticated;
COMMIT;
