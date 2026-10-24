import "server-only";
import { database } from "@/lib/server/db";
export function takeRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
) {
  const db = database();
  db.prepare(
    `INSERT INTO rate_limits (bucket,key,window_start,count) VALUES (?,?,?,1)
    ON CONFLICT(bucket,key) DO UPDATE SET
      count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
      window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END`,
  ).run(bucket, key, now, now - windowMs, now - windowMs);
  const row = db
    .prepare(
      "SELECT count, window_start FROM rate_limits WHERE bucket = ? AND key = ?",
    )
    .get(bucket, key);
  return {
    allowed: Number(row?.count) <= limit,
    retryAfter: Math.max(
      1,
      Math.ceil((Number(row?.window_start) + windowMs - now) / 1000),
    ),
  };
}
