import { createHash } from "node:crypto";
import { generateObject } from "ai";
import { z } from "zod";
import { conditionPolicy } from "@/lib/condition";
import {
  workspaceAccess,
  requestWorkspace,
} from "@/lib/server/workspace-condition";
import { generatedPlanSchema } from "@/lib/tasks";
import {
  DECOMPOSE_PROMPT_VERSION,
  decomposeSystemPrompt,
} from "@/lib/prompts/decompose";
import { requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { geminiConfiguration, safeGenerationError } from "@/lib/server/gemini";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export const maxDuration = 60;
const inputSchema = z
  .object({ brief: z.string().trim().min(10).max(16000) })
  .strict();
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (
      !conditionPolicy(
        (await workspaceAccess(identity, requestWorkspace(request))).condition,
      ).decompose
    )
      throw new HttpError(403, "AI task aids are disabled for this condition.");
    const { brief } = inputSchema.parse(await readJson(request, 100000));
    const rate = await takeRateLimit("decompose", identity.userId, 5, 60000);
    if (!rate.allowed)
      return Response.json(
        { error: "Please wait a minute before generating another plan." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
      );
    const config = geminiConfiguration();
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          brief,
          model: config.id,
          version: DECOMPOSE_PROMPT_VERSION,
        }),
      )
      .digest("hex");
    const db = database();
    const cached = await db
      .prepare(
        "SELECT result FROM task_generation_cache WHERE user_id = ? AND input_hash = ? AND expires_at > ?",
      )
      .get(identity.userId, hash, Date.now());
    const headers = { "Cache-Control": "no-store" };
    if (cached) {
      const result = generatedPlanSchema.safeParse(
        JSON.parse(String(cached.result)),
      );
      if (result.success)
        return Response.json({ plan: result.data, cached: true }, { headers });
    }
    try {
      const result = await generateObject({
        model: config.model,
        providerOptions: config.providerOptions,
        schema: generatedPlanSchema,
        system: decomposeSystemPrompt,
        prompt: JSON.stringify({ brief }),
        maxOutputTokens: 3000,
        maxRetries: 0,
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25000),
        ]),
      });
      if (result.finishReason !== "stop") throw new Error("Incomplete plan");
      const plan = generatedPlanSchema.parse(result.object);
      if (request.signal.aborted) throw new Error("Cancelled");
      await db
        .prepare("DELETE FROM task_generation_cache WHERE expires_at <= ?")
        .run(Date.now());
      await db
        .prepare(
          "INSERT INTO task_generation_cache (user_id,input_hash,result,expires_at) VALUES (?,?,?,?) ON CONFLICT(user_id,input_hash) DO UPDATE SET result=excluded.result, expires_at=excluded.expires_at",
        )
        .run(
          identity.userId,
          hash,
          JSON.stringify(plan),
          Date.now() + 86400000,
        );
      return Response.json({ plan, cached: false }, { headers });
    } catch (error) {
      throw safeGenerationError(error);
    } // Never log prompts or raw provider errors.
  } catch (error) {
    return apiError(error);
  }
}
