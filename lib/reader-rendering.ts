/** Keep small readings eager; large readings retain text and defer visual enhancement. */
export function isLargeReading(characters: number, paragraphs: number) {
  return characters > 50_000 || paragraphs > 100;
}

/** Split without changing whitespace or cutting ordinary words / surrogate pairs. */
export function bionicChunks(text: string, limit = 2400): string[] {
  const size = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 2400));
  const chunks: string[] = [];
  let start = 0;
  const boundary = /\s+/gu;
  while (text.length - start > size) {
    boundary.lastIndex = start + size;
    const match = boundary.exec(text);
    // An unbroken token stays intact, including non-Latin text and graphemes.
    if (!match) break;
    const end = match.index + match[0].length;
    chunks.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) chunks.push(text.slice(start));
  return chunks;
}

/** Approximate off-screen height; CSS remembers the actual height after rendering. */
export function estimatedParagraphLines(text: string) {
  return Math.max(1, Math.ceil(text.length / 58) + text.split("\n").length - 1);
}
