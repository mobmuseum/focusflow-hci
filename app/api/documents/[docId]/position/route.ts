import { z } from "zod";
import { requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { saveReaderPosition } from "@/lib/server/reader-position";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
export const runtime = "nodejs";
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ docId: string }> },
) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const { docId } = await params;
    const document = await repository.document(identity.userId, docId);
    if (!document) throw new HttpError(404, "Document not found.");
    const input = z
      .object({
        paragraphIndex: z
          .number()
          .int()
          .min(0)
          .max(document.paragraphs.length - 1),
      })
      .strict()
      .parse(await readJson(request, 1024));
    await saveReaderPosition(identity.userId, docId, input.paragraphIndex);
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
