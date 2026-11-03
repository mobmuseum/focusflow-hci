import { z } from "zod";
import { quizLibraryImportSchema, sharedReadingSchema } from "@/lib/study-quiz";
import { requireResearcher } from "@/lib/server/study-access";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function GET() {
  try {
    const identity = await requireResearcher();
    return Response.json(
      { quizzes: await quizLibraryRepository.list(identity.userId) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const input = z
      .discriminatedUnion("action", [
        z
          .object({
            action: z.literal("reading"),
            reusable: z.literal(true),
            reading: sharedReadingSchema,
            target: z
              .object({ id: z.uuid(), version: z.number().int().nonnegative() })
              .strict()
              .optional(),
          })
          .strict(),
        z
          .object({
            action: z.literal("import"),
            reusable: z.literal(true),
            quiz: quizLibraryImportSchema,
          })
          .strict(),
        z
          .object({
            action: z.literal("save"),
            reusable: z.literal(true),
            quizId: z.uuid(),
            version: z.number().int().nonnegative(),
            title: quizLibraryImportSchema.shape.title,
          })
          .strict(),
      ])
      .parse(await readJson(request, 150000));
    const quiz =
      input.action === "reading"
        ? await quizLibraryRepository.upload(
            identity.userId,
            input.reading,
            input.target,
          )
        : input.action === "import"
          ? await quizLibraryRepository.import(identity.userId, input.quiz)
          : await quizLibraryRepository.save(
              identity.userId,
              input.quizId,
              input.version,
              input.title,
            );
    return Response.json({ quiz }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const input = z
      .object({ id: z.uuid() })
      .strict()
      .parse(await readJson(request, 1000));
    await quizLibraryRepository.delete(identity.userId, input.id);
    return Response.json({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
