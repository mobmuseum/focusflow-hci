import { DatabaseSync } from "node:sqlite";
import { loadEnvConfig } from "@next/env";
import { existsSync } from "node:fs";
import { purgeExpiredStudyData } from "../lib/study-retention.ts";
loadEnvConfig(process.cwd());
const path = process.env.FOCUSFLOW_DB_PATH ?? ".data/focusflow.sqlite";
if (!existsSync(path)) {
  console.log("No study database exists yet.");
  process.exit(0);
}
const db = new DatabaseSync(path);
try {
  console.log(`Expired enrollments cleaned: ${purgeExpiredStudyData(db)}`);
} finally {
  db.close();
}
