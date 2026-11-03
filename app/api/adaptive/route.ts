import { adaptivePreferencesSchema } from "@/lib/adaptive-engine";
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
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).adaptive
    )
      throw new HttpError(
        403,
        "Adaptive aids are disabled for this condition.",
      );
    return Response.json(
      { preferences: await adaptiveRepository.preferences(identity.userId) },
      { headers: { "Cache-Control": "no-store" } },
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
      ).adaptive
    )
      throw new HttpError(
        403,
        "Adaptive aids are disabled for this condition.",
      );
    const preferences = adaptivePreferencesSchema.parse(
      await readJson(request, 2048),
    );
    await adaptiveRepository.savePreferences(identity.userId, preferences);
    return Response.json({ preferences });
  } catch (error) {
    return apiError(error);
  }
}
