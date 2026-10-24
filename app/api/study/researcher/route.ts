import { requireResearcher } from "@/lib/server/study-access";
import { studyRepository } from "@/lib/server/study-repository";
import {
  studyParticipants,
  studyQuizQueue,
  studySessionRows,
  sessionMetrics,
} from "@/lib/server/study-reporting";
import { apiError } from "@/lib/server/http";
export const runtime = "nodejs";
export async function GET() {
  try {
    await requireResearcher();
    return Response.json(
      {
        config: studyRepository.config(),
        participants: studyParticipants(),
        quizzes: studyQuizQueue(),
        sessions: studySessionRows().map((row) => ({
          id: row.id,
          participantId: row.participantId,
          condition: row.condition,
          status: row.status,
          startedAt: row.startedAt,
          endedAt: row.endedAt,
          metrics: sessionMetrics(row),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
