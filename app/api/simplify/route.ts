import { APICallError, streamText } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { conditionPolicy } from "@/lib/condition";
import { workspaceAccess } from "@/lib/server/workspace-condition";
import {
  simplifyInputSchema,
  simplifyOutputSchema,
  verifiedExcerpt,
} from "@/lib/simplify";
import { simplifySystemPrompt } from "@/lib/prompts/simplify";
import { requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
import {
  cachedSimplification,
  cacheSimplification,
  simplifyHash,
} from "@/lib/server/simplify-cache";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = simplifyInputSchema.parse(await readJson(request, 100000));
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, { kind: "document", id: input.docId }))
          .condition,
      ).simplify
    )
      throw new HttpError(
        403,
        "AI reading aids are disabled for this condition.",
      );
    const document = await repository.document(identity.userId, input.docId);
    if (!document) throw new HttpError(404, "Document not found.");
    const excerpt = verifiedExcerpt(document.paragraphs, input.selection);
    if (!excerpt)
      throw new HttpError(400, "Choose a passage from this document.");
    const rate = await takeRateLimit("simplify", identity.userId, 10, 60000);
    if (!rate.allowed)
      return Response.json(
        {
          error: "You’ve reached the reading-aid limit. Try again in a minute.",
        },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
      );
    const model =
      process.env.GOOGLE_GENERATIVE_AI_MODEL?.trim() || "gemini-3.5-flash-lite";
    const hash = simplifyHash(
      excerpt.selection,
      excerpt.context,
      `google:${model}`,
    );
    const cached = await cachedSimplification(identity.userId, hash);
    const headers = {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (cached)
      return new Response(cached, {
        headers: { ...headers, "X-Simplify-Cache": "hit" },
      });
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
    if (!apiKey)
      throw new HttpError(
        503,
        "AI simplification is unavailable right now. Your original text is still here.",
      );
    const abort = new AbortController();
    const google = createGoogleGenerativeAI({ apiKey });
    let providerError: HttpError | undefined;
    const result = streamText({
      model: google(model),
      system: simplifySystemPrompt,
      prompt: JSON.stringify(excerpt),
      // Keep the output budget for the passage rather than lengthy reasoning.
      providerOptions: model.startsWith("gemini-3")
        ? { google: { thinkingConfig: { thinkingLevel: "low" } } }
        : undefined,
      maxOutputTokens: 1200,
      maxRetries: 0,
      abortSignal: AbortSignal.any([
        request.signal,
        abort.signal,
        AbortSignal.timeout(25000),
      ]),
      onError: ({ error }) => {
        // Only retain a safe message; provider errors may contain document text.
        providerError = generationError(error);
      },
    });
    const iterator = result.textStream[Symbol.asyncIterator]();
    let first: IteratorResult<string>;
    try {
      first = await iterator.next();
    } catch (error) {
      throw providerError ?? generationError(error);
    }
    // The SDK can report an error through onError and then end textStream.
    if (providerError) throw providerError;
    if (first.done)
      throw new HttpError(
        503,
        "No simplification was returned. Your original text is still here.",
      );
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let text = "";
        try {
          let chunk: IteratorResult<string> = first;
          while (!chunk.done) {
            text += chunk.value;
            if (text.length > 20000) throw new Error("Output limit");
            controller.enqueue(encoder.encode(chunk.value));
            chunk = await iterator.next();
          }
          if (providerError) throw providerError;
          if ((await result.finishReason) !== "stop")
            throw new Error("Incomplete model response");
          const validated = simplifyOutputSchema.parse(text);
          if (!abort.signal.aborted && !request.signal.aborted)
            await cacheSimplification(identity.userId, hash, validated);
          controller.close();
        } catch {
          controller.error(
            new Error("The simplification stopped before it finished."),
          );
        }
      },
      async cancel() {
        abort.abort();
        await iterator.return?.();
      },
    });
    return new Response(stream, {
      headers: { ...headers, "X-Simplify-Cache": "miss" },
    });
  } catch (error) {
    return apiError(error);
  }
}

function generationError(error: unknown): HttpError {
  if (APICallError.isInstance(error) && error.statusCode === 429)
    return new HttpError(
      429,
      "Google AI Studio's usage limit has been reached. Wait a moment and try again; if it continues, check your project's quota in AI Studio.",
    );
  return new HttpError(
    503,
    "AI simplification is unavailable right now. Please try again later.",
  );
}
