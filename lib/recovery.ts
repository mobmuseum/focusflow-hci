import { z } from "zod";
import type { ReadingDocument } from "@/lib/models";

export const readingAnchorSchema = z
  .object({
    docId: z.string().uuid(),
    paragraphIndex: z.number().int().nonnegative(),
    sentenceIndex: z.number().int().nonnegative(),
    granularity: z.enum(["sentence", "paragraph"]),
  })
  .strict();
export type ReadingAnchor = z.infer<typeof readingAnchorSchema>;
export const summarySchema = z
  .object({
    takeaways: z.array(z.string().trim().min(1).max(400)).min(2).max(3),
  })
  .strict();
export type ReadingSummary = z.infer<typeof summarySchema>;
export const summaryRequestSchema = readingAnchorSchema;

/** A bounded tail of content up to the anchor; never include unread sentences. */
export function recoveryExcerpt(
  document: ReadingDocument,
  anchor: ReadingAnchor,
  maxCharacters = 12000,
) {
  const paragraph = document.paragraphs[anchor.paragraphIndex];
  if (
    !paragraph ||
    anchor.docId !== document.id ||
    !paragraph.sentences[anchor.sentenceIndex]
  )
    return null;
  const current =
    anchor.granularity === "paragraph"
      ? paragraph.text
      : paragraph.sentences
          .slice(0, anchor.sentenceIndex + 1)
          .map((sentence) => sentence.text)
          .join("");
  let content = current;
  for (
    let index = anchor.paragraphIndex - 1;
    index >= 0 && content.length < maxCharacters;
    index--
  )
    content = `${document.paragraphs[index]!.text}\n\n${content}`;
  // The beginning may be clipped; the prompt explicitly handles partial excerpts.
  return {
    content: content.slice(-maxCharacters),
    paragraph,
    sentence: paragraph.sentences[anchor.sentenceIndex]!,
  };
}
