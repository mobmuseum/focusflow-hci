import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { studyQuizSchema } from "@/lib/study-quiz";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ quizId: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const identity = await requireResearcher();
    const id = z.uuid().parse((await context.params).quizId);
    return Response.json(
      { quiz: await quizLibraryRepository.review(identity.userId, id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const id = z.uuid().parse((await context.params).quizId);
    const input = z
      .discriminatedUnion("action", [
        z
          .object({
            action: z.enum(["save", "approve"]),
            version: z.number().int().nonnegative(),
            content: studyQuizSchema,
            reviewed: z.boolean().optional(),
          })
          .strict(),
        z
          .object({
            action: z.literal("cancel_generation"),
            version: z.number().int().nonnegative(),
          })
          .strict(),
      ])
      .parse(await readJson(request, 50000));
    if (input.action === "approve" && !input.reviewed)
      throw new HttpError(
        400,
        "Confirm that you reviewed every question before approving.",
      );
    const quiz =
      input.action === "cancel_generation"
        ? await quizLibraryRepository.cancelGeneration(
            identity.userId,
            id,
            input.version,
          )
        : await quizLibraryRepository.edit(
            identity.userId,
            id,
            input.version,
            input.action,
            input.content,
          );
    return Response.json({ quiz });
  } catch (error) {
    return apiError(error);
  }
}
