import { timingSafeEqual } from "node:crypto";
import { database } from "@/lib/server/db";
import { purgeExpiredStudyData } from "@/lib/study-retention";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (
    !secret ||
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const cleaned = await purgeExpiredStudyData(database());
    return Response.json(
      { cleaned },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Study cleanup could not complete." },
      { status: 500 },
    );
  }
}
