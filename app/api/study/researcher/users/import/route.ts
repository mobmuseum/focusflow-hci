import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
import {
  createImportedUsers,
  previewUserImport,
} from "@/lib/server/user-import";
import { UserImportError } from "@/lib/user-import";

export const runtime = "nodejs";
export const maxDuration = 60;
const inputSchema = z
  .object({
    action: z.enum(["preview", "create"]),
    users: z.unknown(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const input = inputSchema.parse(await readJson(request, 200_000));
    if (
      !(
        await takeRateLimit(
          `user_import_${input.action}`,
          identity.userId,
          input.action === "create" ? 10 : 60,
          15 * 60_000,
        )
      ).allowed
    )
      throw new HttpError(
        429,
        "Please wait a few minutes before importing more users.",
      );
    const result =
      input.action === "preview"
        ? await previewUserImport(identity.userId, input.users)
        : await createImportedUsers(identity.userId, input.users);
    return Response.json(result, {
      status: input.action === "create" ? 201 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof UserImportError)
      return Response.json(
        { error: error.message, issues: error.issues },
        {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        },
      );
    return apiError(error);
  }
}
