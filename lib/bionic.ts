export interface BionicSegment {
  text: string;
  bold: boolean;
}
const latinWord =
  /\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Produces text segments, never HTML. Unicode, whitespace and punctuation are preserved. */
export function bionic(text: string, intensity = 0.45): BionicSegment[] {
  if (!text) return [];
  const amount = Math.max(
    0,
    Math.min(1, Number.isFinite(intensity) ? intensity : 0.45),
  );
  if (amount === 0) return [{ text, bold: false }];
  const segments: BionicSegment[] = [];
  let cursor = 0;
  function append(value: string, bold: boolean) {
    if (!value) return;
    const last = segments.at(-1);
    if (last?.bold === bold) last.text += value;
    else segments.push({ text: value, bold });
  }
  for (const match of text.matchAll(latinWord)) {
    append(text.slice(cursor, match.index), false);
    const word = match[0];
    const letters = [...graphemes.segment(word)];
    const count = Math.max(1, Math.ceil(letters.length * amount));
    const cut = letters[count]?.index ?? word.length;
    append(word.slice(0, cut), true);
    append(word.slice(cut), false);
    cursor = match.index + word.length;
  }
  append(text.slice(cursor), false);
  return segments;
}
