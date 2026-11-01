import { z } from "zod";
import { quizAnswersSchema } from "@/lib/study-quiz";
import { requireIdentity } from "@/lib/server/auth";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const identity = await requireIdentity();
    const id = z
      .string()
      .uuid()
      .parse(new URL(request.url).searchParams.get("sessionId"));
    return Response.json(
      { quiz: await quizRepository.publicQuiz(identity, id) },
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
      .discriminatedUnion("action", [
        z
          .object({
            action: z.literal("submit"),
            sessionId: z.string().uuid(),
            answers: quizAnswersSchema,
          })
          .strict(),
        z
          .object({ action: z.literal("skip"), sessionId: z.string().uuid() })
          .strict(),
      ])
      .parse(await readJson(request, 2048));
    const score = await quizRepository.answer(
      identity,
      input.sessionId,
      input.action === "submit" ? input.answers : null,
      input.action === "skip",
    );
    return Response.json({
      score,
      status: await studyRepository.status(identity),
    });
  } catch (error) {
    return apiError(error);
  }
}
