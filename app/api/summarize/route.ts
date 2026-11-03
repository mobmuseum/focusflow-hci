import { createHash, randomUUID } from "node:crypto";
import { generateObject } from "ai";
import { conditionPolicy } from "@/lib/condition";
import { workspaceAccess } from "@/lib/server/workspace-condition";
import {
  recoveryExcerpt,
  summaryRequestSchema,
  summarySchema,
} from "@/lib/recovery";
import {
  SUMMARY_PROMPT_VERSION,
  summarizeSystemPrompt,
} from "@/lib/prompts/summarize";
import { requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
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
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const anchor = summaryRequestSchema.parse(await readJson(request, 2048));
    if (
      !conditionPolicy(
        (
          await workspaceAccess(identity, {
            kind: "document",
            id: anchor.docId,
          })
        ).condition,
      ).recovery
    )
      throw new HttpError(
        403,
        "Recovery aids are disabled for this condition.",
      );
    const document = await repository.document(identity.userId, anchor.docId);
    if (!document) throw new HttpError(404, "Document not found.");
    const excerpt = recoveryExcerpt(document, anchor);
    if (!excerpt) throw new HttpError(400, "Choose a valid reading position.");
    const rate = await takeRateLimit("summarize", identity.userId, 5, 60000);
    if (!rate.allowed)
      return Response.json(
        { error: "Please wait a minute before requesting more takeaways." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
      );
    const config = geminiConfiguration("summary");
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          anchor,
          content: excerpt.content,
          model: config.id,
          version: SUMMARY_PROMPT_VERSION,
        }),
      )
      .digest("hex");
    const db = database();
    const cached = await db
      .prepare(
        "SELECT content FROM summaries WHERE user_id=? AND document_id=? AND input_hash=? AND expires_at>?",
      )
      .get(identity.userId, document.id, hash, Date.now());
    const headers = { "Cache-Control": "no-store" };
    if (cached) {
      const summary = summarySchema.safeParse(
        JSON.parse(String(cached.content)),
      );
      if (summary.success)
        return Response.json(
          { summary: summary.data, cached: true },
          { headers },
        );
    }
    try {
      const result = await generateObject({
        model: config.model,
        providerOptions: config.providerOptions,
        schema: summarySchema,
        system: summarizeSystemPrompt,
        prompt: JSON.stringify({ excerpt: excerpt.content }),
        maxOutputTokens: 1200,
        maxRetries: 0,
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25000),
        ]),
      });
      if (result.finishReason !== "stop" || request.signal.aborted)
        throw new Error("Incomplete summary");
      const summary = summarySchema.parse(result.object);
      await db
        .prepare("DELETE FROM summaries WHERE expires_at<=?")
        .run(Date.now());
      await db
        .prepare(
          "INSERT INTO summaries(id,user_id,document_id,position,content,created_at,input_hash,expires_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id,input_hash) DO UPDATE SET content=excluded.content,expires_at=excluded.expires_at",
        )
        .run(
          randomUUID(),
          identity.userId,
          document.id,
          anchor.paragraphIndex,
          JSON.stringify(summary),
          new Date().toISOString(),
          hash,
          Date.now() + 86400000,
        );
      return Response.json({ summary, cached: false }, { headers });
    } catch (error) {
      throw safeGenerationError(error, "summary");
    } // No document text or provider errors in logs.
  } catch (error) {
    return apiError(error);
  }
}
