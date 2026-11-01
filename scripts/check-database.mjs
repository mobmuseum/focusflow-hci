import nextEnv from "@next/env";
import { openDatabase } from "../lib/server/database-driver.ts";

nextEnv.loadEnvConfig(process.cwd());
let db;
try {
  db = openDatabase();
  // Verify connectivity and the final schema without reading account/content data.
  await db.prepare("SELECT id,source,version FROM tasks LIMIT 0").all();
  await db.prepare("SELECT input_hash,expires_at FROM summaries LIMIT 0").all();
  await db
    .prepare("SELECT consent_version FROM study_enrollments LIMIT 0")
    .all();
  console.log(
    `Database ready (${process.env.DATABASE_URL ? "Postgres" : "SQLite"}).`,
  );
} catch {
  console.error(
    "Database check failed. Check DATABASE_URL, TLS, network access and the FocusFlow migration. Connection details are not logged.",
  );
  process.exitCode = 1;
} finally {
  await db?.close();
}
