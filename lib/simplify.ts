import { z } from "zod";
import type { Paragraph } from "@/lib/models";
export const SIMPLIFY_PROMPT_VERSION = "reading-simplify-v1";
export const simplifyInputSchema = z
  .object({
    docId: z.string().uuid(),
    selection: z.string().trim().min(1).max(6000),
    context: z.string().max(12000).optional(),
  })
  .strict();
export const simplifyOutputSchema = z.string().trim().min(1).max(20000);
const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
export function verifiedExcerpt(paragraphs: Paragraph[], selection: string) {
  const source = normalize(paragraphs.map((p) => p.text).join("\n\n"));
  const selected = normalize(selection);
  const index = source.indexOf(selected);
  if (index < 0 || !selected) return null;
  return {
    selection: selected,
    context: source.slice(
      Math.max(0, index - 2000),
      Math.min(source.length, index + selected.length + 2000),
    ),
  };
}
