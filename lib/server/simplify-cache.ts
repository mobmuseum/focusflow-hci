import "server-only";
import { createHash } from "node:crypto";
import { database } from "@/lib/server/db";
import { SIMPLIFY_PROMPT_VERSION } from "@/lib/simplify";
export function simplifyHash(
  selection: string,
  context: string,
  model: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        selection,
        context,
        model,
        version: SIMPLIFY_PROMPT_VERSION,
      }),
    )
    .digest("hex");
}
export function cachedSimplification(userId: string, hash: string) {
  const row = database()
    .prepare(
      "SELECT result FROM simplification_cache WHERE user_id = ? AND input_hash = ? AND expires_at > ?",
    )
    .get(userId, hash, Date.now());
  return row ? String(row.result) : null;
}
export function cacheSimplification(
  userId: string,
  hash: string,
  result: string,
) {
  const db = database();
  db.prepare("DELETE FROM simplification_cache WHERE expires_at <= ?").run(
    Date.now(),
  );
  db.prepare(
    "INSERT INTO simplification_cache (user_id,input_hash,result,expires_at) VALUES (?,?,?,?) ON CONFLICT(user_id,input_hash) DO UPDATE SET result = excluded.result, expires_at = excluded.expires_at",
  ).run(userId, hash, result, Date.now() + 86400000);
}
