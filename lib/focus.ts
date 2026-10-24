import type { Paragraph } from "@/lib/models";
export interface FocusUnit {
  id: string;
  text: string;
  paragraphIndex: number;
  sentenceIndex: number;
}
export function focusUnits(
  paragraphs: Paragraph[],
  granularity: "sentence" | "paragraph",
): FocusUnit[] {
  return paragraphs.flatMap((p, paragraphIndex) =>
    granularity === "paragraph"
      ? [{ id: p.id, text: p.text, paragraphIndex, sentenceIndex: 0 }]
      : p.sentences.map((s, sentenceIndex) => ({
          ...s,
          paragraphIndex,
          sentenceIndex,
        })),
  );
}
export function clampFocus(index: number, count: number) {
  return Math.min(Math.max(0, Math.trunc(index)), Math.max(0, count - 1));
}
