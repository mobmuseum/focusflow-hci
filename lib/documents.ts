import { z } from "zod";
import type { Paragraph, ReadingDocument } from "@/lib/models";
export const MAX_CHARACTERS = 1_000_000;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const documentInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    format: z.enum(["paste", "txt", "md", "pdf"]),
    text: z
      .string()
      .min(1)
      .max(MAX_CHARACTERS)
      .refine((text) => text.replace(/\u0000/g, "").trim().length > 0),
    pageCount: z.number().int().min(1).max(500).default(1),
  })
  .strict();
export type DocumentInput = z.infer<typeof documentInputSchema>;

export function segmentDocument(text: string, locale = "en"): Paragraph[] {
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .trim();
  if (!normalized) return [];
  const segmenter = new Intl.Segmenter(locale, { granularity: "sentence" });
  return normalized
    .split(/\n[\t ]*\n+/)
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value, index) => ({
      id: `p-${index}`,
      text: value,
      sentences: [...segmenter.segment(value)].map(
        (sentence, sentenceIndex) => ({
          id: `p-${index}-s-${sentenceIndex}`,
          text: sentence.segment,
        }),
      ),
    }));
}
export function createDocument(input: DocumentInput): ReadingDocument {
  const parsed = documentInputSchema.parse(input);
  return {
    id: crypto.randomUUID(),
    title: parsed.title,
    format: parsed.format,
    paragraphs: segmentDocument(parsed.text),
    characterCount: parsed.text.length,
    pageCount: parsed.pageCount,
    createdAt: new Date().toISOString(),
  };
}
