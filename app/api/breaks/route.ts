import { conditionPolicy } from "@/lib/condition";
import {
  workspaceAccess,
  requestWorkspace,
} from "@/lib/server/workspace-condition";
import { requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { readTaskTimer } from "@/lib/server/task-timer";
import { advanceTimer } from "@/lib/timer";
import { apiError, assertSameOrigin, HttpError } from "@/lib/server/http";
export const runtime = "nodejs";
/** Pause the current timer atomically; ending a break never resumes it. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).breaks
    )
      throw new HttpError(403, "Break aids are disabled for this condition.");
    const db = database();
    return await db.transaction(async () => {
      const previous = await readTaskTimer(identity.userId);
      const timer =
        previous?.state === "running"
          ? advanceTimer(previous, "pause", Date.now())
          : null;
      if (timer)
        await db
          .prepare(
            "UPDATE task_timers SET remaining_ms=?,started_at=NULL,state=?,version=? WHERE user_id=?",
          )
          .run(timer.remainingMs, timer.state, timer.version, identity.userId);
      return Response.json(
        { pausedTimer: timer },
        { headers: { "Cache-Control": "no-store" } },
      );
    });
  } catch (error) {
    return apiError(error);
  }
}
