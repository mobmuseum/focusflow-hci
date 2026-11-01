import { requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { createDocument, documentInputSchema } from "@/lib/documents";
import { takeRateLimit } from "@/lib/server/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    if (!(await takeRateLimit("import", identity.userId, 20, 60000)).allowed)
      throw new HttpError(
        429,
        "Please wait a moment before importing another document.",
      );
    const input = documentInputSchema.parse(
      await readJson(request, 6 * 1024 * 1024),
    );
    const document = createDocument(input);
    await repository.saveDocument(identity.userId, document);
    return Response.json(
      {
        id: document.id,
        paragraphs: document.paragraphs.length,
        sentences: document.paragraphs.reduce(
          (count, p) => count + p.sentences.length,
          0,
        ),
      },
      { status: 201 },
    );
  } catch (error) {
    return apiError(error);
  }
}
