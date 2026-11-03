import "server-only";
import { createHash, randomUUID } from "node:crypto";
import {
  normalizedQuizSource,
  quizLibraryImportSchema,
  studyQuizSchema,
  validateQuiz,
  type QuizLibraryItem,
  type StudyQuiz,
} from "@/lib/study-quiz";
import { database } from "@/lib/server/db";
import { HttpError } from "@/lib/server/http";
import { isResearcher } from "@/lib/server/study-access";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { studyAudit } from "@/lib/server/study-repository";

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
) {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  await database()
    .prepare(
      "INSERT INTO study_quiz_library(id,title,source_hash,content,created_at) VALUES (?,?,?,?,?)",
    )
    .run(id, title, hash, JSON.stringify(content), createdAt);
  await studyAudit(userId, "quiz_library_save", id);
  return { id, title, sourceHash: hash, createdAt } satisfies QuizLibraryItem;
}
export const quizLibraryRepository = {
  async list(userId: string) {
    await authorize(userId);
    return (await database()
      .prepare(
        'SELECT id,title,source_hash "sourceHash",created_at "createdAt" FROM study_quiz_library ORDER BY created_at DESC,id',
      )
      .all()) as unknown as QuizLibraryItem[];
  },
  async import(userId: string, raw: unknown) {
    return database().transaction(async () => {
      await authorize(userId);
      const input = quizLibraryImportSchema.parse(raw);
      let content: StudyQuiz;
      try {
        content = validateQuiz(input.content, input.source);
      } catch {
        throw new HttpError(
          400,
          "Every evidence quote must occur exactly in the supplied source passage.",
        );
      }
      return insert(userId, input.title, sourceHash(input.source), content);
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
          "SELECT source_hash,content FROM study_quiz_library WHERE id=?",
        )
        .get(id);
      if (!item)
        throw new HttpError(
          404,
          "Saved quiz not found. Refresh the quiz library.",
        );
      const quiz = await quizRepository.review(quizId);
      if (sourceHash(quiz.source) !== item.source_hash)
        throw new HttpError(
          409,
          "This saved quiz is for a different reading. Use the same complete passage.",
        );
      const saved = studyQuizSchema.parse(JSON.parse(String(item.content)));
      // Reanchor quotes when TXT/PDF imports differ only in whitespace.
      const content = {
        questions: saved.questions.map((question) => {
          const pattern = question.sourceQuote
            .trim()
            .split(/\s+/u)
            .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("\\s+");
          const sourceQuote = quiz.source.match(new RegExp(pattern, "u"))?.[0];
          return {
            ...question,
            sourceQuote: sourceQuote ?? question.sourceQuote,
          };
        }),
      };
      let validated: StudyQuiz;
      try {
        validated = validateQuiz(content, quiz.source);
      } catch {
        throw new HttpError(
          409,
          "The saved evidence does not match this excerpt. Review the source formatting.",
        );
      }
      await quizRepository.edit(userId, quizId, version, "save", validated);
      await database()
        .prepare("UPDATE study_quizzes SET library_id=? WHERE id=?")
        .run(id, quizId);
      await studyAudit(userId, "quiz_library_reuse", quizId);
      return quizRepository.review(quizId);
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
