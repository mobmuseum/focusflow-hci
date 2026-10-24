import "server-only";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { migrateDatabase } from "@/lib/server/migrations";

const globalDb = globalThis as typeof globalThis & {
  focusflowDb?: DatabaseSync;
};
export function database() {
  if (!globalDb.focusflowDb) {
    const path = process.env.FOCUSFLOW_DB_PATH ?? ".data/focusflow.sqlite";
    if (path !== ":memory:")
      mkdirSync(dirname(resolve(path)), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec(readFileSync(resolve("lib/server/schema.sql"), "utf8"));
    migrateDatabase(db);
    globalDb.focusflowDb = db;
  }
  return globalDb.focusflowDb;
}
