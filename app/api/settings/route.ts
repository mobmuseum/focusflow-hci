import { settingsSchema } from "@/lib/settings";
import { conditionPolicy } from "@/lib/condition";
import {
  workspaceAccess,
  requestWorkspace,
} from "@/lib/server/workspace-condition";
import { requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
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
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).typography
    )
      throw new HttpError(
        403,
        "Reading tools are disabled for the baseline condition.",
      );
    const input = settingsSchema.parse(await readJson(request, 4096));
    await repository.saveSettings(identity.userId, input);
    return Response.json({ settings: input });
  } catch (error) {
    return apiError(error);
  }
}
