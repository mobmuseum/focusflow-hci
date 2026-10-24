import { z } from "zod";
import { conditionSchema } from "@/lib/condition";
import { requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { readTaskTimer } from "@/lib/server/task-timer";
import { advanceTimer } from "@/lib/timer";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
export const runtime = "nodejs";
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    if (process.env.ALLOW_CONDITION_SWITCH !== "true")
      throw new HttpError(403, "Condition assignment is managed by the study.");
    const identity = await requireIdentity();
    if (
      database()
        .prepare(
          "SELECT participant_id FROM study_enrollments WHERE participant_id=?",
        )
        .get(identity.participant.id)
    )
      throw new HttpError(
        403,
        "Your condition is assigned by the researcher for this study.",
      );
    const input = z
      .object({ condition: conditionSchema })
      .strict()
      .parse(await readJson(request, 1024));
    const db = database();
    db.exec("BEGIN IMMEDIATE");
    try {
      const timer = readTaskTimer(identity.userId);
      if (timer?.state === "running") {
        const paused = advanceTimer(timer, "pause", Date.now());
        db.prepare(
          "UPDATE task_timers SET remaining_ms=?,started_at=NULL,state=?,version=? WHERE user_id=?",
        ).run(
          paused.remainingMs,
          paused.state,
          paused.version,
          identity.userId,
        );
      }
      db.prepare(
        "UPDATE sessions SET ended_at = ? WHERE participant_id = ? AND ended_at IS NULL",
      ).run(new Date().toISOString(), identity.participant.id);
      db.prepare("UPDATE participants SET condition = ? WHERE id = ?").run(
        input.condition,
        identity.participant.id,
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return Response.json({ condition: input.condition });
  } catch (error) {
    return apiError(error);
  }
}
