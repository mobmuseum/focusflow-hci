import { generateObject } from "ai";
import { z } from "zod";
import { prepareQuizDraft } from "@/lib/quiz-draft";
import { QUIZ_PROMPT_VERSION, quizSystemPrompt } from "@/lib/prompts/quiz";
import { requireResearcher } from "@/lib/server/study-access";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { geminiConfiguration, safeGenerationError } from "@/lib/server/gemini";
import { takeRateLimit } from "@/lib/server/rate-limit";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(
  request: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  let claim: { id: string; version: number } | null = null;
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const id = z.uuid().parse((await context.params).quizId);
    const input = z
      .object({ version: z.number().int().nonnegative() })
      .strict()
      .parse(await readJson(request, 1024));
    if (
      !(await takeRateLimit("quiz_generate", identity.userId, 5, 60000)).allowed
    )
      throw new HttpError(
        429,
        "Please wait a minute before generating another quiz.",
      );
    const config = geminiConfiguration("quiz");
    const current = await quizLibraryRepository.claimGeneration(
      identity.userId,
      id,
      input.version,
    );
    claim = { id, version: current.version };
    const draft = prepareQuizDraft(current.source!);
    try {
      const result = await generateObject({
        model: config.model,
        providerOptions: config.providerOptions,
        schema: draft.schema,
        system: quizSystemPrompt,
        prompt: JSON.stringify({
          version: QUIZ_PROMPT_VERSION,
          passages: draft.passages,
        }),
        maxOutputTokens: 4500,
        maxRetries: 0,
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25000),
        ]),
      });
      if (result.finishReason !== "stop" || request.signal.aborted)
        throw new Error("Incomplete quiz");
      const quiz = await quizLibraryRepository.finishGeneration(
        identity.userId,
        id,
        current.version,
        draft.resolve(result.object),
      );
      claim = null;
      return Response.json(
        { quiz },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw safeGenerationError(error, "quiz");
    }
  } catch (error) {
    return apiError(error);
  } finally {
    if (claim)
      await quizLibraryRepository.releaseGeneration(claim.id, claim.version);
  }
}
