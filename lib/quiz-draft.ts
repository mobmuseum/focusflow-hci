import { z } from "zod";
import { studyQuizSchema, validateQuiz } from "@/lib/study-quiz";

/** Give the model source IDs; only the server copies evidence into the draft. */
export function prepareQuizDraft(source: string) {
  const passages: { id: string; text: string }[] = [];
  for (let start = 0; start < source.length;) {
    let end = Math.min(start + 350, source.length);
    if (end < source.length) {
      const boundary = Math.max(
        source.lastIndexOf(" ", end),
        source.lastIndexOf("\n", end),
      );
      if (boundary > start + 175) end = boundary;
      // Do not split a UTF-16 surrogate pair at either passage boundary.
      const last = source.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end--;
    }
    const text = source.slice(start, end).trim();
    if (text.length >= 8)
      passages.push({ id: `source-${passages.length + 1}`, text });
    if (end === source.length) break;
    // Overlap keeps a boundary-spanning phrase available as a complete quote.
    start = end - 50;
    const first = source.charCodeAt(start);
    if (first >= 0xdc00 && first <= 0xdfff) start++;
  }
  if (!passages.length) throw new Error("The excerpt is too short for a quiz.");
  const fields = studyQuizSchema.shape.questions.element.shape;
  const schema = z
    .object({
      questions: z
        .array(
          z
            .object({
              prompt: fields.prompt,
              options: fields.options,
              answer: fields.answer,
              explanation: fields.explanation,
              sourceId: z.enum(passages.map((passage) => passage.id)),
            })
            .strict(),
        )
        .length(5),
    })
    .strict();
  const evidence = new Map(
    passages.map((passage) => [passage.id, passage.text]),
  );
  return {
    passages,
    schema,
    resolve(raw: unknown) {
      const draft = schema.parse(raw);
      return validateQuiz(
        {
          questions: draft.questions.map(({ sourceId, ...question }) => ({
            ...question,
            sourceQuote: evidence.get(sourceId)!,
          })),
        },
        source,
      );
    },
  };
}
