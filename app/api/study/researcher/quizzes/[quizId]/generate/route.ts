import { generateObject } from "ai";
import { z } from "zod";
import { prepareQuizDraft } from "@/lib/quiz-draft";
import { QUIZ_PROMPT_VERSION, quizSystemPrompt } from "@/lib/prompts/quiz";
import { requireResearcher } from "@/lib/server/study-access";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { studyAudit } from "@/lib/server/study-repository";
import { database } from "@/lib/server/db";
import { geminiConfiguration, safeGenerationError } from "@/lib/server/gemini";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export const maxDuration = 60;
/** Assessment drafting is researcher-only and available for both study conditions. */
export async function POST(
  request: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  let claim: { id: string; version: number; previous: string } | null = null;
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const id = z
      .string()
      .uuid()
      .parse((await context.params).quizId);
    const input = z
      .object({ version: z.number().int().nonnegative() })
      .strict()
      .parse(await readJson(request, 1024));
    const quiz = await quizRepository.review(id);
    if (
      quiz.version !== input.version ||
      !["requested", "draft", "rejected"].includes(quiz.status)
    )
      throw new HttpError(
        409,
        "The quiz changed or is already frozen. Reload before generating.",
      );
    if (
      !(await takeRateLimit("quiz_generate", identity.userId, 5, 60000))
        .allowed ||
      !(
        await takeRateLimit(
          "quiz_generate_participant",
          quiz.participantId,
          5,
          60000,
        )
      ).allowed
    )
      throw new HttpError(
        429,
        "Please wait a minute before generating another quiz.",
      );
    const config = geminiConfiguration("quiz");
    const draft = prepareQuizDraft(quiz.source);
    const claimed = await database()
      .prepare(
        "UPDATE study_quizzes SET status='generating',version=version+1 WHERE id=? AND version=? AND status IN ('requested','draft','rejected')",
      )
      .run(id, quiz.version);
    if (claimed.changes !== 1)
      throw new HttpError(409, "The quiz changed. Reload before generating.");
    claim = { id, version: quiz.version + 1, previous: quiz.status };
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
      const content = draft.resolve(result.object);
      const current = await quizRepository.review(id); // Consent/expiry are rechecked after the external call.
      if (current.version !== claim.version || current.status !== "generating")
        throw new HttpError(409, "The request changed while generating.");
      const saved = await database()
        .prepare(
          "UPDATE study_quizzes SET content=?,status='draft',version=version+1,library_id=NULL WHERE id=? AND version=?",
        )
        .run(JSON.stringify(content), id, claim.version);
      if (saved.changes !== 1)
        throw new HttpError(409, "The request changed while generating.");
      await studyAudit(identity.userId, "quiz_generated", id);
      claim = null;
      return Response.json(
        { quiz: await quizRepository.review(id) },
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
      await database()
        .prepare(
          "UPDATE study_quizzes SET status=? WHERE id=? AND version=? AND status='generating'",
        )
        .run(claim.previous, claim.id, claim.version);
  }
}
