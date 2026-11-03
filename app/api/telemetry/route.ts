import { requireIdentity } from "@/lib/server/auth";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { telemetryBatchSchema } from "@/lib/telemetry-schema";
import { repository } from "@/lib/server/repository";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (
      !(await takeRateLimit("telemetry", identity.userId, 120, 60000)).allowed
    )
      throw new HttpError(429, "Please try again later.");
    const input = telemetryBatchSchema.parse(await readJson(request));
    await repository.ingest(
      identity.participant.id,
      null, // Each event's owned session supplies its frozen study condition.
      input.events,
    );
    return new Response(null, { status: 204 });
  } catch (error) {
    return apiError(error);
  }
}
