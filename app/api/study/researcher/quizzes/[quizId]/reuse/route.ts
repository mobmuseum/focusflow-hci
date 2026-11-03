import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const quizId = z.uuid().parse((await context.params).quizId);
    const input = z
      .object({ templateId: z.uuid(), version: z.number().int().nonnegative() })
      .strict()
      .parse(await readJson(request, 1000));
    return Response.json({
      quiz: await quizLibraryRepository.reuse(
        identity.userId,
        input.templateId,
        quizId,
        input.version,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
