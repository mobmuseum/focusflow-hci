import { DatabaseSync } from "node:sqlite";
import { loadEnvConfig } from "@next/env";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
loadEnvConfig(process.cwd());
const [action, email] = process.argv.slice(2);
if (!["grant", "revoke"].includes(action) || !email) {
  console.error(
    "Usage: node scripts/researcher.mjs grant|revoke researcher@example.test",
  );
  process.exit(1);
}
const path = process.env.FOCUSFLOW_DB_PATH ?? ".data/focusflow.sqlite";
if (!existsSync(resolve(path))) {
  console.error("Run the app and register your researcher account first.");
  process.exit(1);
}
const db = new DatabaseSync(path);
try {
  const user = db
    .prepare("SELECT id FROM users WHERE email=?")
    .get(email.trim().toLowerCase());
  if (!user) {
    console.error(
      "Register this account in FocusFlow before granting researcher access.",
    );
    process.exitCode = 1;
  } else {
    db.exec(
      "CREATE TABLE IF NOT EXISTS study_roles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,granted_at TEXT NOT NULL)",
    );
    if (action === "grant")
      db.prepare(
        "INSERT OR IGNORE INTO study_roles(user_id,granted_at) VALUES (?,?)",
      ).run(user.id, new Date().toISOString());
    else db.prepare("DELETE FROM study_roles WHERE user_id=?").run(user.id);
    console.log(
      `Researcher access ${action === "grant" ? "granted" : "revoked"}. Refresh the app.`,
    );
  }
} finally {
  db.close();
}
