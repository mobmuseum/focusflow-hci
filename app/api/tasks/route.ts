import { requireIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { createTaskSchema } from "@/lib/tasks";
import { conditionPolicy } from "@/lib/condition";
import {
  workspaceAccess,
  requestWorkspace,
} from "@/lib/server/workspace-condition";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function GET() {
  try {
    const identity = await requireIdentity();
    return Response.json(
      { tasks: await taskRepository.list(identity.userId) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = createTaskSchema.parse(await readJson(request, 100000));
    if (
      input.source === "ai" &&
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).decompose
    )
      throw new HttpError(403, "AI task aids are disabled for this condition.");
    if (
      !(await takeRateLimit("tasks:create", identity.userId, 20, 60000)).allowed
    )
      throw new HttpError(
        429,
        "Please wait a moment before creating another task.",
      );
    return Response.json(
      { task: await taskRepository.create(identity.userId, input) },
      { status: 201 },
    );
  } catch (error) {
    return apiError(error);
  }
}
