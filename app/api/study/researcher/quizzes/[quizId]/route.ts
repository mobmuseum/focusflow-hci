import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import { quizRepository } from "@/lib/server/study-quiz-repository";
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
    await requireResearcher();
    const id = z
      .string()
      .uuid()
      .parse((await context.params).quizId);
    return Response.json(
      { quiz: await quizRepository.review(id) },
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
    const id = z
      .string()
      .uuid()
      .parse((await context.params).quizId);
    const input = z
      .object({
        action: z.enum(["save", "approve", "reject"]),
        version: z.number().int().nonnegative(),
        content: z.unknown().optional(),
        reviewed: z.boolean().optional(),
      })
      .strict()
      .parse(await readJson(request, 50000));
    if (input.action === "approve" && !input.reviewed)
      throw new HttpError(
        400,
        "Confirm that you reviewed every question before approving.",
      );
    return Response.json({
      quiz: await quizRepository.edit(
        identity.userId,
        id,
        input.version,
        input.action,
        input.content,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
