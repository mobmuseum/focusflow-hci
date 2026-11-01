import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { taskMutationSchema } from "@/lib/tasks";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ taskId: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const identity = await requireIdentity();
    const { taskId } = await context.params;
    const task = await taskRepository.get(
      identity.userId,
      z.string().uuid().parse(taskId),
    );
    if (!task) throw new HttpError(404, "Task not found.");
    return Response.json(
      { task },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const { taskId } = await context.params;
    const input = taskMutationSchema.parse(await readJson(request, 100000));
    const task = await taskRepository.mutate(
      identity.userId,
      z.string().uuid().parse(taskId),
      input,
    );
    return Response.json({
      task,
      progress: await taskRepository.daily(identity.userId, input.timeZone),
    });
  } catch (error) {
    return apiError(error);
  }
}
