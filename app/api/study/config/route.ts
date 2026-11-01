import { z } from "zod";
import { studyConfigSchema } from "@/lib/study";
import { requireResearcher } from "@/lib/server/study-access";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const input = z
      .object({
        version: z.number().int().nonnegative(),
        config: studyConfigSchema,
      })
      .strict()
      .parse(await readJson(request, 100000));
    return Response.json({
      config: await studyRepository.saveConfig(
        identity.userId,
        input.config,
        input.version,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
