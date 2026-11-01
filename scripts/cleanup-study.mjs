import nextEnv from "@next/env";
import { existsSync } from "node:fs";
import { openDatabase } from "../lib/server/database-driver.ts";
import { purgeExpiredStudyData } from "../lib/study-retention.ts";
nextEnv.loadEnvConfig(process.cwd());
const path = process.env.FOCUSFLOW_DB_PATH ?? ".data/focusflow.sqlite";
if (!process.env.DATABASE_URL && !existsSync(path)) {
  console.log("No study database exists yet.");
  process.exit(0);
}
const db = openDatabase();
try {
  console.log(
    `Expired enrollments cleaned: ${await purgeExpiredStudyData(db)}`,
  );
} catch {
  console.error(
    "Could not clean expired study data. Check the database connection and migrations.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
