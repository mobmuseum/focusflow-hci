import { expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { migrateDatabase } from "@/lib/server/migrations";

it("opens a version-5 library and leaves existing quiz entries unapproved and without copied excerpts", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE study_quiz_library(id TEXT PRIMARY KEY,title TEXT NOT NULL,source_hash TEXT NOT NULL,content TEXT NOT NULL,created_at TEXT NOT NULL);
      INSERT INTO study_quiz_library VALUES ('kept','Keep quiz','hash','{}','date'); PRAGMA user_version=5;`);
    // Opening SQLite runs CREATE IF NOT EXISTS schema before additive migrations.
    db.exec(readFileSync("lib/server/schema.sql", "utf8"));
    migrateDatabase(db);
    migrateDatabase(db);
    expect(
      db
        .prepare(
          "SELECT id,content,source_excerpt,status,version FROM study_quiz_library",
        )
        .get(),
    ).toEqual({
      id: "kept",
      content: "{}",
      source_excerpt: null,
      status: "draft",
      version: 0,
    });
    expect(db.prepare("PRAGMA user_version").get()!.user_version).toBe(6);
  } finally {
    db.close();
  }
});

it("upgrades an existing version-4 quiz without replacing its content", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE study_quizzes(id TEXT PRIMARY KEY,content TEXT);
      INSERT INTO study_quizzes VALUES ('existing','keep this quiz'); PRAGMA user_version=4;`);
    migrateDatabase(db);
    migrateDatabase(db);
    expect(db.prepare("SELECT * FROM study_quizzes").get()).toEqual({
      id: "existing",
      content: "keep this quiz",
      library_id: null,
    });
    expect(db.prepare("SELECT * FROM study_quiz_library").all()).toEqual([]);
    expect(db.prepare("PRAGMA user_version").get()!.user_version).toBe(6);
  } finally {
    db.close();
  }
});

it("upgrades a withdrawn version-3 enrollment without losing its history or personal data", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const schema = readFileSync("lib/server/schema.sql", "utf8").replace(
      "expires_at INTEGER NOT NULL, withdrawn_at TEXT",
      "expires_at INTEGER NOT NULL",
    );
    db.exec(schema);
    db.exec(`
      INSERT INTO users(id,display_name,created_at) VALUES ('owner','Keep name','2026-11-01');
      INSERT INTO participants(id,user_id,condition) VALUES ('participant','owner','baseline');
      INSERT INTO study_enrollments(participant_id,consent_version,consent_snapshot,consented_at,withdrawn_at,expires_at)
        VALUES ('participant',0,'{}','','2026-11-02T00:00:00.000Z',9999999999999);
      INSERT INTO sessions(id,participant_id,started_at) VALUES ('session','participant','2026-11-01');
      INSERT INTO study_sessions(session_id,condition,config_version,initial_steps,status,expires_at)
        VALUES ('session','baseline',1,'[]','abandoned',9999999999999);
      PRAGMA user_version=3;
    `);
    migrateDatabase(db);
    migrateDatabase(db);
    expect(
      db.prepare("SELECT withdrawn_at FROM study_withdrawals").all(),
    ).toEqual([{ withdrawn_at: "2026-11-02T00:00:00.000Z" }]);
    expect(
      db.prepare("SELECT withdrawn_at FROM study_sessions").get()!.withdrawn_at,
    ).toBe("2026-11-02T00:00:00.000Z");
    expect(
      db.prepare("SELECT display_name FROM users").get()!.display_name,
    ).toBe("Keep name");
    expect(db.prepare("PRAGMA user_version").get()!.user_version).toBe(6);
  } finally {
    db.close();
  }
});
