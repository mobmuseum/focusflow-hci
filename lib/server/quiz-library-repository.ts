import "server-only";
import { createHash, randomUUID } from "node:crypto";
import {
  normalizedQuizSource,
  quizLibraryImportSchema,
  studyQuizSchema,
  validateQuiz,
  reanchorQuiz,
  sharedReadingSchema,
  type SharedQuizReview,
  type PreparedReading,
  type QuizLibraryItem,
  type StudyQuiz,
} from "@/lib/study-quiz";
import { database } from "@/lib/server/db";
import { HttpError } from "@/lib/server/http";
import { isResearcher } from "@/lib/server/study-access";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { studyAudit } from "@/lib/server/study-repository";
import { studyRepository } from "@/lib/server/study-repository";
import { createDocument } from "@/lib/documents";
import { studyExcerpt } from "@/lib/study-quiz";
import { repository } from "@/lib/server/repository";
import type { Identity } from "@/lib/models";

async function authorize(userId: string) {
  if (!(await isResearcher(userId)))
    throw new HttpError(403, "Researcher access is required.");
}
function sourceHash(source: string) {
  return createHash("sha256")
    .update(normalizedQuizSource(source))
    .digest("hex");
}
async function insert(
  userId: string,
  title: string,
  hash: string,
  content: StudyQuiz,
  source: string | null = null,
) {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  await database()
    .prepare(
      "INSERT INTO study_quiz_library(id,title,source_hash,content,created_at,source_excerpt,content_locked) VALUES (?,?,?,?,?,?,0)",
    )
    .run(id, title, hash, JSON.stringify(content), createdAt, source);
  await studyAudit(userId, "quiz_library_save", id);
  return {
    id,
    title,
    sourceHash: hash,
    createdAt,
    status: "draft",
    version: 0,
    hasReading: source !== null,
    hasQuiz: true,
  } satisfies QuizLibraryItem;
}
export const quizLibraryRepository = {
  async list(userId: string) {
    await authorize(userId);
    return (
      await database()
        .prepare(
          'SELECT id,title,source_hash "sourceHash",created_at "createdAt",status,version,source_excerpt IS NOT NULL "hasReading",content<>\'null\' "hasQuiz" FROM study_quiz_library ORDER BY created_at DESC,id',
        )
        .all()
    ).map((row) => ({
      ...row,
      hasReading: !!row.hasReading,
      hasQuiz: !!row.hasQuiz,
    })) as unknown as QuizLibraryItem[];
  },
  async import(userId: string, raw: unknown) {
    return database().transaction(async () => {
      await authorize(userId);
      const input = quizLibraryImportSchema.parse(raw);
      const source = studyExcerpt(
        createDocument({
          title: input.title,
          text: input.source,
          format: "paste",
          pageCount: 1,
        }),
      );
      let content: StudyQuiz;
      try {
        content = reanchorQuiz(
          validateQuiz(input.content, input.source),
          source,
        );
      } catch {
        throw new HttpError(
          400,
          "Every evidence quote must occur exactly in the supplied source passage.",
        );
      }
      return insert(userId, input.title, sourceHash(source), content, source);
    });
  },
  async save(userId: string, quizId: string, version: number, title: string) {
    return database().transaction(async () => {
      await authorize(userId);
      const quiz = await quizRepository.review(quizId);
      if (
        quiz.version !== version ||
        quiz.status !== "approved" ||
        !quiz.content
      )
        throw new HttpError(
          409,
          "Approve the reviewed quiz before saving it to the library, and reload if it changed.",
        );
      return insert(
        userId,
        quizLibraryImportSchema.shape.title.parse(title),
        sourceHash(quiz.source),
        quiz.content,
      );
    });
  },
  async reuse(userId: string, id: string, quizId: string, version: number) {
    return database().transaction(async () => {
      await authorize(userId);
      const item = await database()
        .prepare(
          "SELECT source_hash,content,status FROM study_quiz_library WHERE id=?",
        )
        .get(id);
      if (!item)
        throw new HttpError(
          404,
          "Saved quiz not found. Refresh the quiz library.",
        );
      if (item.status === "generating")
        throw new HttpError(
          409,
          "Wait for generation to finish before reusing this quiz.",
        );
      const quiz = await quizRepository.review(quizId);
      if (sourceHash(quiz.source) !== item.source_hash)
        throw new HttpError(
          409,
          "This saved quiz is for a different reading. Use the same complete passage.",
        );
      let validated: StudyQuiz;
      try {
        validated = reanchorQuiz(JSON.parse(String(item.content)), quiz.source);
      } catch {
        throw new HttpError(
          409,
          "The saved evidence does not match this excerpt. Review the source formatting.",
        );
      }
      await quizRepository.edit(userId, quizId, version, "save", validated);
      await database()
        .prepare(
          "UPDATE study_quiz_library SET content_locked=1,version=version+1 WHERE id=? AND content_locked=0",
        )
        .run(id);
      await database()
        .prepare("UPDATE study_quizzes SET library_id=? WHERE id=?")
        .run(id, quizId);
      await studyAudit(userId, "quiz_library_reuse", quizId);
      return quizRepository.review(quizId);
    });
  },
  async review(userId: string, id: string): Promise<SharedQuizReview> {
    await authorize(userId);
    const row = await database()
      .prepare("SELECT * FROM study_quiz_library WHERE id=?")
      .get(id);
    if (!row) throw new HttpError(404, "Saved reading and quiz not found.");
    const raw: unknown = JSON.parse(String(row.content));
    return {
      id,
      title: String(row.title),
      source: row.source_excerpt === null ? null : String(row.source_excerpt),
      status: row.status as SharedQuizReview["status"],
      version: Number(row.version),
      content: raw === null ? null : studyQuizSchema.parse(raw),
      reusableSourceHash: String(row.source_hash),
      contentLocked: !!row.content_locked,
    };
  },
  async upload(
    userId: string,
    raw: unknown,
    target?: { id: string; version: number },
  ) {
    return database().transaction(async () => {
      await authorize(userId);
      const input = sharedReadingSchema.parse(raw);
      const source = studyExcerpt(
        createDocument({
          title: input.title,
          text: input.source,
          format: input.format,
          pageCount: input.pageCount,
        }),
      );
      if (source.length < 100)
        throw new HttpError(
          400,
          "Choose a reading with at least 100 characters.",
        );
      const id = target?.id ?? randomUUID();
      if (target) {
        const current = await this.review(userId, id);
        if (current.version !== target.version || current.status !== "draft")
          throw new HttpError(
            409,
            "The saved quiz changed or is frozen. Reload before attaching a reading.",
          );
        const row = (await database()
          .prepare("SELECT source_hash FROM study_quiz_library WHERE id=?")
          .get(id))!;
        if (row.source_hash !== sourceHash(source))
          throw new HttpError(
            409,
            "Attach the same complete reading this quiz was created for.",
          );
        if (current.content) reanchorQuiz(current.content, source);
        await database()
          .prepare(
            "UPDATE study_quiz_library SET source_excerpt=?,reading_format=?,page_count=?,version=version+1 WHERE id=?",
          )
          .run(source, input.format, input.pageCount, id);
      } else {
        // A JSON null represents a reading whose quiz has not been written yet.
        await database()
          .prepare(
            "INSERT INTO study_quiz_library(id,title,source_hash,content,created_at,source_excerpt,reading_format,page_count,content_locked) VALUES (?,?,?,'null',?,?,?,?,0)",
          )
          .run(
            id,
            input.title,
            sourceHash(source),
            new Date().toISOString(),
            source,
            input.format,
            input.pageCount,
          );
      }
      await studyAudit(userId, "study_reading_upload", id);
      return this.review(userId, id);
    });
  },
  async edit(
    userId: string,
    id: string,
    version: number,
    action: "save" | "approve",
    raw: unknown,
  ) {
    return database().transaction(async () => {
      await authorize(userId);
      const current = await this.review(userId, id);
      if (current.version !== version || current.status !== "draft")
        throw new HttpError(
          409,
          "The reading and quiz changed or are already frozen. Reload their latest state.",
        );
      if (!current.source)
        throw new HttpError(
          409,
          "Upload the matching reading before approving this shared quiz.",
        );
      let content: StudyQuiz;
      try {
        content = reanchorQuiz(raw, current.source);
      } catch {
        throw new HttpError(
          400,
          "Complete five distinct questions, four options each, correct answers, explanations and exact evidence from this reading.",
        );
      }
      const comparable = (quiz: StudyQuiz | null) =>
        quiz
          ? JSON.stringify(
              quiz.questions.map((question) => ({
                ...question,
                sourceQuote: normalizedQuizSource(question.sourceQuote),
              })),
            )
          : null;
      if (
        current.contentLocked &&
        comparable(current.content) !== comparable(content)
      )
        throw new HttpError(
          409,
          "This question set has already been shared and is fixed. Create a new library entry to change questions.",
        );
      await database()
        .prepare(
          "UPDATE study_quiz_library SET content=?,status=?,version=version+1,reviewer_id=?,reviewed_at=?,content_locked=? WHERE id=?",
        )
        .run(
          JSON.stringify(content),
          action === "approve" ? "approved" : "draft",
          action === "approve" ? userId : null,
          action === "approve" ? new Date().toISOString() : null,
          Number(current.contentLocked || action === "approve"),
          id,
        );
      await studyAudit(userId, `quiz_library_${action}`, id);
      return this.review(userId, id);
    });
  },
  async claimGeneration(userId: string, id: string, version: number) {
    return database().transaction(async () => {
      const current = await this.review(userId, id);
      if (
        current.version !== version ||
        current.status !== "draft" ||
        !current.source ||
        current.contentLocked
      )
        throw new HttpError(
          409,
          "Upload a reading and reload an unused draft before generating. Shared questions stay fixed.",
        );
      await database()
        .prepare(
          "UPDATE study_quiz_library SET status='generating',version=version+1 WHERE id=?",
        )
        .run(id);
      return { ...current, version: version + 1 };
    });
  },
  async finishGeneration(
    userId: string,
    id: string,
    version: number,
    raw: unknown,
  ) {
    return database().transaction(async () => {
      const current = await this.review(userId, id);
      if (
        current.version !== version ||
        current.status !== "generating" ||
        !current.source
      )
        throw new HttpError(
          409,
          "The shared quiz changed during generation. Reload it.",
        );
      const content = validateQuiz(raw, current.source);
      await database()
        .prepare(
          "UPDATE study_quiz_library SET content=?,status='draft',version=version+1 WHERE id=?",
        )
        .run(JSON.stringify(content), id);
      await studyAudit(userId, "quiz_library_generated", id);
      return this.review(userId, id);
    });
  },
  async releaseGeneration(id: string, version: number) {
    await database()
      .prepare(
        "UPDATE study_quiz_library SET status='draft' WHERE id=? AND version=? AND status='generating'",
      )
      .run(id, version);
  },
  async cancelGeneration(userId: string, id: string, version: number) {
    return database().transaction(async () => {
      const current = await this.review(userId, id);
      if (current.version !== version || current.status !== "generating")
        throw new HttpError(
          409,
          "The generation changed. Reload its latest state.",
        );
      await database()
        .prepare(
          "UPDATE study_quiz_library SET status='draft',version=version+1 WHERE id=?",
        )
        .run(id);
      await studyAudit(userId, "quiz_library_cancel_generation", id);
      return this.review(userId, id);
    });
  },
  async prepared(identity: Identity): Promise<PreparedReading[]> {
    await this.requireCurrentConsent(identity);
    return (await database()
      .prepare(
        "SELECT id,title,LENGTH(source_excerpt) characters FROM study_quiz_library WHERE status='approved' AND source_excerpt IS NOT NULL ORDER BY created_at DESC,id",
      )
      .all()) as unknown as PreparedReading[];
  },
  async requireCurrentConsent(identity: Identity) {
    const enrollment = await studyRepository.eligible(identity.participant.id);
    if (enrollment.consentVersion !== (await studyRepository.config()).version)
      throw new HttpError(
        409,
        "Review the updated study information before choosing a prepared reading.",
      );
    return enrollment;
  },
  async acquire(identity: Identity, id: string) {
    return database().transaction(async () => {
      const enrollment = await this.requireCurrentConsent(identity);
      const row = await database()
        .prepare(
          "SELECT * FROM study_quiz_library WHERE id=? AND status='approved' AND source_excerpt IS NOT NULL",
        )
        .get(id);
      if (!row)
        throw new HttpError(
          404,
          "This prepared reading is no longer available. Refresh the list.",
        );
      const existing = await database()
        .prepare(
          "SELECT q.id,q.document_id FROM study_quizzes q JOIN documents d ON d.id=q.document_id WHERE q.participant_id=? AND d.user_id=? AND q.library_id=? AND q.status='approved' AND q.expires_at>? ORDER BY q.created_at DESC LIMIT 1",
        )
        .get(identity.participant.id, identity.userId, id, Date.now());
      let document = existing
        ? await repository.document(
            identity.userId,
            String(existing.document_id),
          )
        : null;
      let quizId = existing ? String(existing.id) : null;
      if (!document) {
        const source = String(row.source_excerpt);
        const content = validateQuiz(JSON.parse(String(row.content)), source);
        document = createDocument({
          title: String(row.title),
          text: source,
          format: sharedReadingSchema.shape.format.parse(row.reading_format),
          pageCount: Number(row.page_count),
        });
        await repository.saveDocument(identity.userId, document);
        quizId = randomUUID();
        await database()
          .prepare(
            "INSERT INTO study_quizzes(id,participant_id,document_id,source_hash,source_excerpt,content,status,version,created_at,reviewer_id,reviewed_at,expires_at,library_id) VALUES (?,?,?,?,?,?,'approved',1,?,?,?,?,?)",
          )
          .run(
            quizId,
            identity.participant.id,
            document.id,
            createHash("sha256").update(studyExcerpt(document)).digest("hex"),
            studyExcerpt(document),
            JSON.stringify(content),
            new Date().toISOString(),
            row.reviewer_id as string,
            row.reviewed_at as string,
            enrollment.expiresAt,
            id,
          );
      }
      const summary = {
        id: document.id,
        title: document.title,
        format: document.format,
        characterCount: document.characterCount,
        pageCount: document.pageCount,
        createdAt: document.createdAt,
      };
      return {
        document: summary,
        quiz: (await quizRepository.list(identity.participant.id)).find(
          (quiz) => quiz.id === quizId,
        )!,
      };
    });
  },
  async delete(userId: string, id: string) {
    return database().transaction(async () => {
      await authorize(userId);
      const result = await database()
        .prepare("DELETE FROM study_quiz_library WHERE id=?")
        .run(id);
      if (!result.changes) throw new HttpError(404, "Saved quiz not found.");
      await studyAudit(userId, "quiz_library_delete", id);
    });
  },
};
