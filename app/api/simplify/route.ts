import { streamText } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { conditionPolicy } from "@/lib/condition";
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
export const maxDuration = 30;
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (!conditionPolicy(identity.participant.condition).simplify)
      throw new HttpError(
        403,
        "AI reading aids are disabled for this condition.",
      );
    const input = simplifyInputSchema.parse(await readJson(request, 100000));
    const document = repository.document(identity.userId, input.docId);
    if (!document) throw new HttpError(404, "Document not found.");
    const excerpt = verifiedExcerpt(document.paragraphs, input.selection);
    if (!excerpt)
      throw new HttpError(400, "Choose a passage from this document.");
    const rate = takeRateLimit("simplify", identity.userId, 10, 60000);
    if (!rate.allowed)
      return Response.json(
        {
          error: "You’ve reached the reading-aid limit. Try again in a minute.",
        },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
      );
    const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
    const hash = simplifyHash(excerpt.selection, excerpt.context, model);
    const cached = cachedSimplification(identity.userId, hash);
    const headers = {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (cached)
      return new Response(cached, {
        headers: { ...headers, "X-Simplify-Cache": "hit" },
      });
    if (!process.env.ANTHROPIC_API_KEY)
      throw new HttpError(
        503,
        "AI simplification is unavailable right now. Your original text is still here.",
      );
    const abort = new AbortController();
    const anthropic = createAnthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
    const result = streamText({
      model: anthropic(model),
      system: simplifySystemPrompt,
      prompt: JSON.stringify(excerpt),
      maxOutputTokens: 1200,
      maxRetries: 0,
      abortSignal: AbortSignal.any([
        request.signal,
        abort.signal,
        AbortSignal.timeout(25000),
      ]),
      onError: () => {}, // Provider errors can include request content. Never log them.
    });
    const iterator = result.textStream[Symbol.asyncIterator]();
    let first: IteratorResult<string>;
    try {
      first = await iterator.next();
    } catch {
      throw new HttpError(
        503,
        "AI simplification is unavailable right now. Please try again later.",
      );
    }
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
          if ((await result.finishReason) !== "stop")
            throw new Error("Incomplete model response");
          const validated = simplifyOutputSchema.parse(text);
          if (!abort.signal.aborted && !request.signal.aborted)
            cacheSimplification(identity.userId, hash, validated);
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
