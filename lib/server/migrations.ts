import type { DatabaseSync } from "node:sqlite";

/** Additive migration: never replace an existing user's reading or task data. */
export function migrateDatabase(db: DatabaseSync) {
  const version = Number(
    db.prepare("PRAGMA user_version").get()?.user_version ?? 0,
  );
  if (version < 2) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const taskColumns = db.prepare("PRAGMA table_info(tasks)").all();
      const stepColumns = db.prepare("PRAGMA table_info(subtasks)").all();
      if (!taskColumns.some((column) => column.name === "version"))
        db.exec(
          "ALTER TABLE tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 0",
        );
      if (!taskColumns.some((column) => column.name === "source"))
        db.exec(
          "ALTER TABLE tasks ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'",
        );
      if (!stepColumns.some((column) => column.name === "completed_at"))
        db.exec("ALTER TABLE subtasks ADD COLUMN completed_at TEXT");
      db.exec("PRAGMA user_version = 2; COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (version < 3) {
    db.exec("BEGIN IMMEDIATE");
    try {
      // Older unit fixtures may contain only task tables.
      const summaries = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='summaries'",
        )
        .get();
      if (summaries) {
        const columns = db.prepare("PRAGMA table_info(summaries)").all();
        if (!columns.some((column) => column.name === "input_hash"))
          db.exec("ALTER TABLE summaries ADD COLUMN input_hash TEXT");
        if (!columns.some((column) => column.name === "expires_at"))
          db.exec("ALTER TABLE summaries ADD COLUMN expires_at INTEGER");
        db.exec(
          "CREATE UNIQUE INDEX IF NOT EXISTS summaries_user_hash ON summaries(user_id,input_hash)",
        );
      }
      db.exec("PRAGMA user_version = 3; COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (version < 4) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const study = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='study_enrollments'",
        )
        .get();
      if (study) {
        const columns = db.prepare("PRAGMA table_info(study_sessions)").all();
        if (!columns.some((column) => column.name === "withdrawn_at"))
          db.exec("ALTER TABLE study_sessions ADD COLUMN withdrawn_at TEXT");
        db.exec(`
          CREATE TABLE IF NOT EXISTS study_withdrawals (
            participant_id TEXT NOT NULL REFERENCES participants(id), withdrawn_at TEXT NOT NULL,
            PRIMARY KEY(participant_id, withdrawn_at)
          );
          INSERT INTO study_withdrawals(participant_id,withdrawn_at)
            SELECT participant_id,withdrawn_at FROM study_enrollments WHERE withdrawn_at IS NOT NULL
            ON CONFLICT DO NOTHING;
          UPDATE study_sessions SET withdrawn_at=(
            SELECT e.withdrawn_at FROM sessions s JOIN study_enrollments e ON e.participant_id=s.participant_id
            WHERE s.id=study_sessions.session_id
          ) WHERE withdrawn_at IS NULL;
        `);
      }
      db.exec("PRAGMA user_version = 4; COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (version < 5) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const quizzes = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='study_quizzes'",
        )
        .get();
      if (quizzes) {
        const columns = db.prepare("PRAGMA table_info(study_quizzes)").all();
        if (!columns.some((column) => column.name === "library_id"))
          db.exec("ALTER TABLE study_quizzes ADD COLUMN library_id TEXT");
        db.exec(`CREATE TABLE IF NOT EXISTS study_quiz_library (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, source_hash TEXT NOT NULL,
          content TEXT NOT NULL, created_at TEXT NOT NULL
        )`);
      }
      db.exec("PRAGMA user_version = 5; COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (version < 6) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const library = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='study_quiz_library'",
        )
        .get();
      if (library) {
        const columns = db
          .prepare("PRAGMA table_info(study_quiz_library)")
          .all();
        for (const [name, definition] of [
          ["source_excerpt", "TEXT"],
          ["reading_format", "TEXT NOT NULL DEFAULT 'paste'"],
          ["page_count", "INTEGER NOT NULL DEFAULT 1"],
          ["status", "TEXT NOT NULL DEFAULT 'draft'"],
          ["version", "INTEGER NOT NULL DEFAULT 0"],
          ["reviewer_id", "TEXT REFERENCES users(id)"],
          ["reviewed_at", "TEXT"],
          ["content_locked", "INTEGER NOT NULL DEFAULT 1"],
        ] as const) {
          if (!columns.some((column) => column.name === name))
            db.exec(
              `ALTER TABLE study_quiz_library ADD COLUMN ${name} ${definition}`,
            );
        }
        db.exec(
          "CREATE INDEX IF NOT EXISTS study_quiz_library_source_status ON study_quiz_library(source_hash,status)",
        );
      }
      db.exec("PRAGMA user_version = 6; COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
