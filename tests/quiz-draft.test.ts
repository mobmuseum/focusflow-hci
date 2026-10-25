import { expect, it } from "vitest";
import { prepareQuizDraft } from "@/lib/quiz-draft";

const source =
  "A library trial compared two rooms.\n\nStudents chose their own room, so the results do not establish causation.  The quieter room was rated ‘comfortable’, but quiz scores were similar. This qualification matters when interpreting the findings.";

function draft(sourceId: string) {
  return {
    questions: Array.from({ length: 5 }, (_, index) => ({
      prompt: `Which conclusion is supported by the reading, item ${index + 1}?`,
      options: [
        "The findings do not establish causation",
        "All students performed better",
        "Noise is a proven cause",
        "Room choice was randomized",
      ],
      answer: 0,
      explanation: "Students chose their own room.",
      sourceId,
    })),
  };
}

it("attaches original evidence instead of asking the model to reproduce quotes", () => {
  const prepared = prepareQuizDraft(source);
  const content = prepared.resolve(draft(prepared.passages[0]!.id));
  expect(content.questions).toHaveLength(5);
  for (const question of content.questions) {
    expect(question.sourceQuote).toBe(source);
    expect(question).not.toHaveProperty("sourceId");
  }
  expect(content.questions[0]!.sourceQuote).toContain("\n\n");
  expect(content.questions[0]!.sourceQuote).toContain("  ");
  expect(content.questions[0]!.sourceQuote).toContain("‘comfortable’");
});

it("rejects invented evidence IDs and model-written quotes", () => {
  const prepared = prepareQuizDraft(source);
  expect(() => prepared.resolve(draft("invented-source"))).toThrow();
  const invalid = draft(prepared.passages[0]!.id);
  expect(() =>
    prepared.resolve({
      questions: invalid.questions.map((question) => ({
        ...question,
        sourceQuote: "A paraphrase that never appeared in the source.",
      })),
    }),
  ).toThrow();
});

it("retains distinct-question and answer-option validation", () => {
  const prepared = prepareQuizDraft(source);
  const invalid = draft(prepared.passages[0]!.id);
  invalid.questions[1]!.prompt = invalid.questions[0]!.prompt;
  expect(() => prepared.resolve(invalid)).toThrow("Questions must differ");
  const repeatedOptions = draft(prepared.passages[0]!.id);
  repeatedOptions.questions[0]!.options[1] =
    repeatedOptions.questions[0]!.options[0]!;
  expect(() => prepared.resolve(repeatedOptions)).toThrow(
    "Each answer option must differ",
  );
});

it("bounds long PDF-style and non-Latin evidence without changing source text", () => {
  const reading = (
    "A long passage keeps its original\nline breaks and\tspacing. " +
    "تساعد بيئة القراءة المريحة بعض الطلاب. 学生可以选择阅读设置。 📚🧠 "
  ).repeat(100);
  const prepared = prepareQuizDraft(reading);
  expect(prepared.passages.length).toBeGreaterThan(1);
  for (const passage of prepared.passages) {
    expect(passage.text.length).toBeGreaterThanOrEqual(8);
    expect(passage.text.length).toBeLessThanOrEqual(350);
    expect(reading).toContain(passage.text);
    expect(passage.text).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/u);
  }
  const last = prepared.passages.at(-1)!;
  const content = prepared.resolve(draft(last.id));
  expect(content.questions[0]!.sourceQuote).toBe(last.text);
});

it("rejects unusably short evidence rather than fabricating a passage", () => {
  expect(() => prepareQuizDraft(" \n ")).toThrow("too short");
});
