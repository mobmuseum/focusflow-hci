import nextEnv from "@next/env";
import { openDatabase } from "../lib/server/database-driver.ts";
import { databaseDiagnostic } from "../lib/server/database-diagnostic.ts";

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
  await db.prepare("SELECT withdrawn_at FROM study_sessions LIMIT 0").all();
  await db.prepare("SELECT withdrawn_at FROM study_withdrawals LIMIT 0").all();
  await db.prepare("SELECT id FROM study_quiz_library LIMIT 0").all();
  await db.prepare("SELECT library_id FROM study_quizzes LIMIT 0").all();
  await db
    .prepare(
      "SELECT source_excerpt,status,version,content_locked FROM study_quiz_library LIMIT 0",
    )
    .all();
  // A single successful query misses transaction-pooler concurrency failures.
  const probes = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      db.prepare("SELECT CAST(? AS INTEGER) AS value").get(index),
    ),
  );
  if (probes.some((row, index) => row?.value !== index))
    throw new Error("Concurrent database replies did not match.");
  await db.transaction(async () => {
    await db.prepare("SELECT 1").get();
  });
  console.log(
    `Database ready (${process.env.DATABASE_URL ? "Postgres" : "SQLite"}).`,
  );
} catch (error) {
  const diagnostic = databaseDiagnostic(error);
  console.error(
    `Database check failed [${diagnostic.code}]. ${diagnostic.message} Connection details are not logged.`,
  );
  process.exitCode = 1;
} finally {
  await db?.close();
}
