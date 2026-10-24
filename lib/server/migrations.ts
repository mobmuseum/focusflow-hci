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
}
