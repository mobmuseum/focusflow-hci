import "server-only";
import { randomUUID } from "node:crypto";
import { initialCondition } from "@/lib/condition";
import {
  validateImportUsers,
  UserImportError,
  type ImportUser,
} from "@/lib/user-import";
import { hashPassword } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { HttpError } from "@/lib/server/http";
import { isResearcher } from "@/lib/server/study-access";
import { studyAudit } from "@/lib/server/study-repository";

async function checkResearcher(researcherId: string) {
  if (!(await isResearcher(researcherId)))
    throw new HttpError(403, "Researcher access is required.");
}

async function checkExistingUsers(users: ImportUser[]) {
  const existing = await database()
    .prepare(
      `SELECT lower(email) email FROM users WHERE lower(email) IN (${users.map(() => "?").join(",")})`,
    )
    .all(...users.map((user) => user.email));
  const emails = new Set(existing.map((user) => String(user.email)));
  const issues = users
    .filter((user) => emails.has(user.email))
    .map((user) => ({
      row: user.row,
      message:
        "An account with this email already exists. Existing accounts cannot be imported.",
    }));
  if (issues.length) throw new UserImportError(issues);
}

export async function previewUserImport(researcherId: string, raw: unknown) {
  await checkResearcher(researcherId);
  const users = validateImportUsers(raw);
  await checkExistingUsers(users);
  return { count: users.length };
}

export async function createImportedUsers(researcherId: string, raw: unknown) {
  await checkResearcher(researcherId);
  const users = validateImportUsers(raw);
  await checkExistingUsers(users);
  // Bound CPU/memory: derive hashes sequentially, outside the database transaction.
  const accounts: (ImportUser & { id: string; hash: string })[] = [];
  for (const user of users)
    accounts.push({
      ...user,
      id: randomUUID(),
      hash: await hashPassword(user.password),
    });
  const db = database();
  return db.transaction(async () => {
    // Recheck authorization and duplicates after hashing, including concurrent imports.
    await checkResearcher(researcherId);
    await checkExistingUsers(users);
    const createdAt = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO users (id,email,password_hash,display_name,created_at) VALUES ${accounts.map(() => "(?,?,?,?,?)").join(",")}`,
      )
      .run(
        ...accounts.flatMap((user) => [
          user.id,
          user.email,
          user.hash,
          user.displayName,
          createdAt,
        ]),
      );
    await db
      .prepare(
        `INSERT INTO participants (id,user_id,condition) VALUES ${accounts.map(() => "(?,?,?)").join(",")}`,
      )
      .run(
        ...accounts.flatMap((user) => [
          randomUUID(),
          user.id,
          initialCondition(),
        ]),
      );
    // Account creation does not grant roles, consent, enrollment or study assignment.
    await studyAudit(researcherId, "users_imported");
    return { created: accounts.length };
  });
}
