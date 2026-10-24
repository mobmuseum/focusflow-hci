import "server-only";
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
}
