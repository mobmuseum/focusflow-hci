import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Identity } from "@/lib/models";
import {
  gradeQuiz,
  studyExcerpt,
  validateQuiz,
  normalizedQuizSource,
  reanchorQuiz,
  type PublicQuiz,
  type QuizRequestSummary,
} from "@/lib/study-quiz";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
import { studyRepository, studyAudit } from "@/lib/server/study-repository";
import { HttpError } from "@/lib/server/http";

export const quizRepository = {
  async list(participantId: string) {
    return (await database()
      .prepare(
        'SELECT id,document_id "documentId",status,version,created_at "createdAt" FROM study_quizzes WHERE participant_id=? AND expires_at>? ORDER BY created_at DESC',
      )
      .all(participantId, Date.now())) as unknown as QuizRequestSummary[];
  },
  async request(identity: Identity, docId: string) {
    return database().transaction(async () => {
      const enrollment = await studyRepository.eligible(
        identity.participant.id,
      );
      if (
        enrollment.consentVersion !== (await studyRepository.config()).version
      )
        throw new HttpError(
          409,
          "Review the updated study information before submitting a new excerpt.",
        );
      const document = await repository.document(identity.userId, docId);
      if (!document) throw new HttpError(404, "Document not found.");
      const existing = (await this.list(identity.participant.id)).find(
        (quiz) =>
          quiz.documentId === docId &&
          ["requested", "generating", "draft"].includes(quiz.status),
      );
      if (existing) return existing;
      const excerpt = studyExcerpt(document);
      if (excerpt.trim().length < 100)
        throw new HttpError(
          400,
          "Choose a reading with at least 100 characters for a meaningful quiz.",
        );
      const id = randomUUID();
      const prepared = await database()
        .prepare(
          "SELECT id,content,reviewer_id,reviewed_at FROM study_quiz_library WHERE source_hash=? AND status='approved' AND source_excerpt IS NOT NULL ORDER BY reviewed_at DESC,id LIMIT 1",
        )
        .get(
          createHash("sha256")
            .update(normalizedQuizSource(excerpt))
            .digest("hex"),
        );
      const content = prepared
        ? reanchorQuiz(JSON.parse(String(prepared.content)), excerpt)
        : null;
      await database()
        .prepare(
          "INSERT INTO study_quizzes(id,participant_id,document_id,source_hash,source_excerpt,created_at,expires_at,content,status,reviewer_id,reviewed_at,library_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          identity.participant.id,
          docId,
          createHash("sha256").update(excerpt).digest("hex"),
          excerpt,
          new Date().toISOString(),
          enrollment.expiresAt,
          content ? JSON.stringify(content) : null,
          prepared ? "approved" : "requested",
          prepared ? String(prepared.reviewer_id) : null,
          prepared ? String(prepared.reviewed_at) : null,
          prepared ? String(prepared.id) : null,
        );
      return (await this.list(identity.participant.id)).find(
        (item) => item.id === id,
      )!;
    });
  },
  async review(id: string) {
    const row = await database()
      .prepare(
        "SELECT q.* FROM study_quizzes q JOIN study_enrollments e ON e.participant_id=q.participant_id WHERE q.id=? AND e.withdrawn_at IS NULL AND e.expires_at>? AND q.expires_at>?",
      )
      .get(id, Date.now(), Date.now());
    if (!row) throw new HttpError(404, "Quiz request not found.");
    return {
      id,
      participantId: String(row.participant_id),
      source: String(row.source_excerpt),
      sourceHash: String(row.source_hash),
      reusableSourceHash: createHash("sha256")
        .update(normalizedQuizSource(String(row.source_excerpt)))
        .digest("hex"),
      libraryId: row.library_id ? String(row.library_id) : null,
      status: String(row.status),
      version: Number(row.version),
      content: row.content
        ? validateQuiz(
            JSON.parse(String(row.content)),
            String(row.source_excerpt),
          )
        : null,
    };
  },
  async edit(
    researcherId: string,
    id: string,
    version: number,
    action: "save" | "approve" | "reject",
    raw?: unknown,
  ) {
    const db = database();
    return await db.transaction(async () => {
      const quiz = await this.review(id);
      if (
        quiz.version !== version ||
        quiz.status === "approved" ||
        (quiz.status === "generating" && action !== "reject")
      )
        throw new HttpError(
          409,
          "The quiz changed or is already frozen. Reload its latest state.",
        );
      let content = quiz.content;
      if (action !== "reject") {
        try {
          content = validateQuiz(raw, quiz.source);
        } catch {
          throw new HttpError(
            400,
            "Check all five questions, distinct options, correct answers and exact source quotes.",
          );
        }
      }
      await db
        .prepare(
          "UPDATE study_quizzes SET content=?,status=?,version=version+1,reviewer_id=?,reviewed_at=?,library_id=? WHERE id=?",
        )
        .run(
          content ? JSON.stringify(content) : null,
          action === "approve"
            ? "approved"
            : action === "reject"
              ? "rejected"
              : "draft",
          researcherId,
          action === "approve" ? new Date().toISOString() : null,
          JSON.stringify(content) === JSON.stringify(quiz.content)
            ? quiz.libraryId
            : null,
          id,
        );
      await studyAudit(researcherId, `quiz_${action}`, id);
      return await this.review(id);
    });
  },
  async publicQuiz(
    identity: Identity,
    sessionId: string,
  ): Promise<PublicQuiz | null> {
    await studyRepository.eligible(identity.participant.id);
    const session = await studyRepository.session(
      identity.participant.id,
      sessionId,
    );
    if (!session || !["assessment", "completed"].includes(session.status))
      throw new HttpError(
        403,
        "Finish the reading session before opening its quiz.",
      );
    if (!session.quizId || session.quizScore !== null || session.quizSkipped)
      return null;
    const row = await this.review(session.quizId);
    if (
      row.participantId !== identity.participant.id ||
      row.status !== "approved" ||
      !row.content
    )
      throw new HttpError(409, "The approved quiz is unavailable.");
    return {
      id: row.id,
      questions: row.content.questions.map(({ prompt, options }) => ({
        prompt,
        options,
      })),
    };
  },
  async answer(
    identity: Identity,
    sessionId: string,
    answers: unknown,
    skip: boolean,
  ) {
    const db = database();
    return await db.transaction(async () => {
      await studyRepository.eligible(identity.participant.id);
      const session = await studyRepository.session(
        identity.participant.id,
        sessionId,
      );
      if (
        !session ||
        session.status !== "assessment" ||
        !session.quizId ||
        session.quizScore !== null ||
        session.quizSkipped
      )
        throw new HttpError(
          409,
          "The quiz is not available for another submission.",
        );
      const quiz = await this.review(session.quizId);
      if (
        quiz.participantId !== identity.participant.id ||
        !quiz.content ||
        quiz.status !== "approved"
      )
        throw new HttpError(409, "The quiz is unavailable.");
      const score = skip ? null : gradeQuiz(quiz.content, answers);
      await db
        .prepare(
          "UPDATE study_sessions SET quiz_answers=?,quiz_score=?,quiz_skipped=? WHERE session_id=?",
        )
        .run(
          skip ? null : JSON.stringify(answers),
          score,
          Number(skip),
          sessionId,
        );
      await studyRepository.completeIfReady(identity.participant.id, sessionId);
      return score;
    });
  },
};
