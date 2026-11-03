import { z } from "zod";
import type { ReadingDocument } from "@/lib/models";
const questionSchema = z
  .object({
    prompt: z.string().trim().min(10).max(500),
    options: z.array(z.string().trim().min(1).max(200)).length(4),
    answer: z.number().int().min(0).max(3),
    explanation: z.string().trim().min(5).max(500),
    sourceQuote: z.string().trim().min(8).max(350),
  })
  .strict()
  .refine(
    (item) =>
      new Set(item.options.map((option) => option.toLowerCase())).size === 4,
    "Each answer option must differ.",
  );
export const studyQuizSchema = z
  .object({ questions: z.array(questionSchema).length(5) })
  .strict()
  .refine(
    (quiz) =>
      new Set(quiz.questions.map((item) => item.prompt.toLowerCase())).size ===
      5,
    "Questions must differ.",
  );
export type StudyQuiz = z.infer<typeof studyQuizSchema>;
export const quizLibraryImportSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    source: z.string().trim().min(100).max(20000),
    content: studyQuizSchema,
  })
  .strict();
export type QuizLibraryItem = {
  id: string;
  title: string;
  sourceHash: string;
  createdAt: string;
};
export function normalizedQuizSource(source: string) {
  return source.replace(/\s+/gu, " ").trim();
}
export type PublicQuiz = {
  id: string;
  questions: { prompt: string; options: string[] }[];
};
export type QuizRequestSummary = {
  id: string;
  documentId: string;
  status: "requested" | "generating" | "draft" | "approved" | "rejected";
  version: number;
  createdAt: string;
};
export function studyExcerpt(document: ReadingDocument) {
  return document.paragraphs
    .map((paragraph) => paragraph.text)
    .join("\n\n")
    .slice(0, 20000);
}
export function validateQuiz(raw: unknown, source: string): StudyQuiz {
  const quiz = studyQuizSchema.parse(raw);
  if (quiz.questions.some((item) => !source.includes(item.sourceQuote)))
    throw new Error(
      "Every source quote must occur in the submitted reading excerpt.",
    );
  return quiz;
}
export const quizAnswersSchema = z
  .array(z.number().int().min(0).max(3))
  .length(5);
export function gradeQuiz(quiz: StudyQuiz, raw: unknown) {
  const answers = quizAnswersSchema.parse(raw);
  return quiz.questions.reduce(
    (score, question, index) =>
      score + Number(question.answer === answers[index]),
    0,
  );
}
