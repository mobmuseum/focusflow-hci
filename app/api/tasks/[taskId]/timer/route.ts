import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { readTaskTimer, changeTaskTimer } from "@/lib/server/task-timer";
import { conditionPolicy } from "@/lib/condition";
import { timerActionSchema } from "@/lib/timer";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ taskId: string }> };
async function identityFor(context: Context) {
  const identity = await requireIdentity();
  if (!conditionPolicy(identity.participant.condition).timer)
    throw new HttpError(403, "Timers are disabled for this condition.");
  const taskId = z
    .string()
    .uuid()
    .parse((await context.params).taskId);
  if (!(await taskRepository.get(identity.userId, taskId)))
    throw new HttpError(404, "Task not found.");
  return { ...identity, taskId };
}
export async function GET(_request: Request, context: Context) {
  try {
    const identity = await identityFor(context);
    return Response.json(
      { timer: await readTaskTimer(identity.userId), serverNow: Date.now() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const identity = await identityFor(context);
    const input = timerActionSchema.parse(await readJson(request, 1024));
    return Response.json({
      timer: await changeTaskTimer(identity.userId, identity.taskId, input),
      serverNow: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
