import { z } from "zod";
import { startStudySchema, tlxSchema } from "@/lib/study";
import { requireIdentity } from "@/lib/server/auth";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
const actionSchema = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("start"), selection: startStudySchema })
    .strict(),
  z
    .object({ action: z.literal("finish"), sessionId: z.string().uuid() })
    .strict(),
  z
    .object({
      action: z.literal("tlx"),
      sessionId: z.string().uuid(),
      ratings: tlxSchema,
    })
    .strict(),
]);
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = actionSchema.parse(await readJson(request, 5000));
    if (input.action === "start")
      studyRepository.start(identity, input.selection);
    else if (input.action === "finish")
      studyRepository.finish(identity, input.sessionId);
    else studyRepository.saveTlx(identity, input.sessionId, input.ratings);
    return Response.json(studyRepository.status(identity));
  } catch (error) {
    return apiError(error);
  }
}
