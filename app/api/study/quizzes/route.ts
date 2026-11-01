import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function GET() {
  try {
    const identity = await requireIdentity();
    return Response.json(
      { quizzes: await quizRepository.list(identity.participant.id) },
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
    const input = z
      .object({ docId: z.string().uuid(), sharing: z.literal(true) })
      .strict()
      .parse(await readJson(request, 1024));
    if (
      !(await takeRateLimit("quiz_request", identity.userId, 10, 60000)).allowed
    )
      throw new HttpError(429, "Please wait before requesting another quiz.");
    return Response.json({
      quiz: await quizRepository.request(identity, input.docId),
    });
  } catch (error) {
    return apiError(error);
  }
}
