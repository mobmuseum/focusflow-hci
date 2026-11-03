import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import { studyRepository, studyAudit } from "@/lib/server/study-repository";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
import {
  apiError,
  assertSameOrigin,
  HttpError,
  readJson,
} from "@/lib/server/http";
export const runtime = "nodejs";
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const researcher = await requireResearcher();
    const input = z
      .object({ sessionId: z.string().uuid() })
      .strict()
      .parse(await readJson(request, 1024));
    await studyRepository.deleteSession(researcher.userId, input.sessionId);
    return Response.json({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const researcher = await requireResearcher();
    const input = z
      .object({ sessionId: z.string().uuid(), action: z.literal("abandon") })
      .strict()
      .parse(await readJson(request, 1024));
    const row = await database()
      .prepare(
        "SELECT p.user_id FROM sessions s JOIN participants p ON p.id=s.participant_id JOIN study_sessions ss ON ss.session_id=s.id WHERE s.id=?",
      )
      .get(input.sessionId);
    if (!row) throw new HttpError(404, "Study session not found.");
    const identity = await repository.identity(String(row.user_id));
    if (!identity) throw new HttpError(404, "Participant not found.");
    await studyRepository.abandon(identity, input.sessionId);
    await studyAudit(researcher.userId, "session_abandoned", input.sessionId);
    return Response.json({ saved: true });
  } catch (error) {
    return apiError(error);
  }
}
