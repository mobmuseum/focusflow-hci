import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { timeZoneSchema } from "@/lib/tasks";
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
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).momentum
    )
      throw new HttpError(
        403,
        "Progress aids are disabled for this condition.",
      );
    const timeZone = timeZoneSchema.parse(
      new URL(request.url).searchParams.get("timeZone") ?? "UTC",
    );
    return Response.json(
      await taskRepository.daily(identity.userId, timeZone),
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).momentum
    )
      throw new HttpError(
        403,
        "Progress aids are disabled for this condition.",
      );
    const input = z
      .object({
        goal: z.number().int().min(1).max(50),
        timeZone: timeZoneSchema,
      })
      .strict()
      .parse(await readJson(request, 1024));
    await taskRepository.goal(identity.userId, input.goal);
    return Response.json(
      await taskRepository.daily(identity.userId, input.timeZone),
    );
  } catch (error) {
    return apiError(error);
  }
}
