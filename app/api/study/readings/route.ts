import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function GET() {
  try {
    const identity = await requireIdentity();
    return Response.json(
      { readings: await quizLibraryRepository.prepared(identity) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = z
      .object({ readingId: z.uuid() })
      .strict()
      .parse(await readJson(request, 1024));
    if (
      !(await takeRateLimit("study_reading", identity.userId, 20, 60000))
        .allowed
    )
      throw new HttpError(429, "Please wait before choosing another reading.");
    return Response.json(
      await quizLibraryRepository.acquire(identity, input.readingId),
    );
  } catch (error) {
    return apiError(error);
  }
}
