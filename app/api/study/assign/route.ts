import { assignmentSchema } from "@/lib/study";
import { requireResearcher } from "@/lib/server/study-access";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireResearcher();
    const input = assignmentSchema.parse(await readJson(request, 1024));
    await studyRepository.assign(
      identity.userId,
      input.participantId,
      input.condition,
    );
    return Response.json({ saved: true });
  } catch (error) {
    return apiError(error);
  }
}
