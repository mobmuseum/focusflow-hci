import nextEnv from "@next/env";
import { openDatabase } from "../lib/server/database-driver.ts";
nextEnv.loadEnvConfig(process.cwd());
const [action, email] = process.argv.slice(2);
if (!["grant", "revoke"].includes(action) || !email) {
  console.error(
    "Usage: node scripts/researcher.mjs grant|revoke researcher@example.test",
  );
  process.exit(1);
}
const db = openDatabase();
try {
  const user = await db
    .prepare("SELECT id FROM users WHERE email=?")
    .get(email.trim().toLowerCase());
  if (!user) {
    console.error(
      "Register this account in FocusFlow before granting researcher access.",
    );
    process.exitCode = 1;
  } else {
    if (action === "grant")
      await db
        .prepare(
          "INSERT INTO study_roles(user_id,granted_at) VALUES (?,?) ON CONFLICT DO NOTHING",
        )
        .run(user.id, new Date().toISOString());
    else
      await db.prepare("DELETE FROM study_roles WHERE user_id=?").run(user.id);
    console.log(
      `Researcher access ${action === "grant" ? "granted" : "revoked"}. Refresh the app.`,
    );
  }
} catch {
  console.error(
    "Could not update researcher access. Check the database connection and migrations.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
