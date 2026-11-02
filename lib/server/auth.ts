import "server-only";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { initialCondition } from "@/lib/condition";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
import { HttpError } from "@/lib/server/http";

const deriveKey = promisify(scrypt);
const SESSION_DAYS = 30;
const COOKIE = "focusflow_session";
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await deriveKey(password, salt, 64)) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}
export async function verifyPassword(password: string, encoded: string) {
  const [salt, hash] = encoded.split(":");
  if (!salt || !hash) return false;
  const key = (await deriveKey(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}
export async function createUser(
  displayName: string,
  email: string | null,
  passwordHash: string | null,
) {
  const db = database();
  const id = randomUUID();
  await db.transaction(async () => {
    await db
      .prepare(
        "INSERT INTO users (id,email,password_hash,display_name,created_at) VALUES (?,?,?,?,?)",
      )
      .run(id, email, passwordHash, displayName, new Date().toISOString());
    await db
      .prepare("INSERT INTO participants (id,user_id,condition) VALUES (?,?,?)")
      .run(randomUUID(), id, initialCondition());
  });
  return id;
}
export async function startSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const maxAge = SESSION_DAYS * 86400;
  const db = database();
  await db
    .prepare("DELETE FROM auth_sessions WHERE expires_at <= ?")
    .run(Date.now());
  await db
    .prepare(
      "INSERT INTO auth_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
    )
    .run(digest(token), userId, Date.now() + maxAge * 1000);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: !!process.env.VERCEL || process.env.AUTH_COOKIE_SECURE === "true",
    path: "/",
    maxAge,
  });
}
export const getIdentity = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const row = await database()
    .prepare(
      "SELECT user_id FROM auth_sessions WHERE token_hash = ? AND expires_at > ?",
    )
    .get(digest(token), Date.now());
  return row ? await repository.identity(String(row.user_id)) : null;
});
export async function requireIdentity() {
  const identity = await getIdentity();
  if (!identity) throw new HttpError(401, "Please sign in to continue.");
  return identity;
}
export async function requirePageIdentity() {
  const identity = await getIdentity();
  if (!identity) redirect("/login");
  return identity;
}
export async function endSession() {
  const cookieJar = await cookies();
  const token = cookieJar.get(COOKIE)?.value;
  if (token) {
    const db = database();
    const row = await db
      .prepare("SELECT user_id FROM auth_sessions WHERE token_hash = ?")
      .get(digest(token));
    if (row)
      await db
        .prepare(
          "UPDATE sessions SET ended_at = ? WHERE participant_id IN (SELECT id FROM participants WHERE user_id = ?) AND ended_at IS NULL",
        )
        .run(new Date().toISOString(), String(row.user_id));
    await db
      .prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
      .run(digest(token));
  }
  cookieJar.delete(COOKIE);
}
