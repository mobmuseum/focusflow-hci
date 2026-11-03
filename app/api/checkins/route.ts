import { checkinSchema } from "@/lib/adaptive-engine";
import { conditionPolicy } from "@/lib/condition";
import {
  workspaceAccess,
  requestWorkspace,
} from "@/lib/server/workspace-condition";
import { requireIdentity } from "@/lib/server/auth";
import { adaptiveRepository } from "@/lib/server/adaptive-repository";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const access = await workspaceAccess(identity, requestWorkspace(request));
    if (!conditionPolicy(access.condition).checkins)
      throw new HttpError(403, "Check-ins are disabled for this condition.");
    const scores = checkinSchema.parse(await readJson(request, 1024));
    if (!(await takeRateLimit("checkin", identity.userId, 20, 60000)).allowed)
      throw new HttpError(429, "Please wait a minute before another check-in.");
    return Response.json({
      id: await adaptiveRepository.checkin(
        identity,
        scores,
        access.studySessionId,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
