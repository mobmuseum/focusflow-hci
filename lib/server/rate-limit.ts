import "server-only";
import { database } from "@/lib/server/db";
export async function takeRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
) {
  const db = database();
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (bucket,key,window_start,count) VALUES (?,?,?,1)
    ON CONFLICT(bucket,key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start <= ? THEN 1 ELSE rate_limits.count + 1 END,
      window_start = CASE WHEN rate_limits.window_start <= ? THEN excluded.window_start ELSE rate_limits.window_start END
    RETURNING count, window_start`,
    )
    .get(bucket, key, now, now - windowMs, now - windowMs);
  return {
    allowed: Number(row?.count) <= limit,
    retryAfter: Math.max(
      1,
      Math.ceil((Number(row?.window_start) + windowMs - now) / 1000),
    ),
  };
}
