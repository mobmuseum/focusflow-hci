import { describe, expect, it } from "vitest";
import {
  bionicChunks,
  estimatedParagraphLines,
  isLargeReading,
} from "@/lib/reader-rendering";

describe("accessible rendering of large readings", () => {
  it("preserves exact source text, Unicode and whitespace across chunks", () => {
    const text = "An e\u0301tude — مرحبا 世界 👩🏽‍💻.\n\tRead slowly.  ".repeat(
      300,
    );
    const chunks = bionicChunks(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("")).toBe(text);
    expect(chunks.slice(0, -1).every((chunk) => /\s$/u.test(chunk))).toBe(true);
    expect(chunks.every((chunk) => chunk.length < 2500)).toBe(true);
  });
  it("retains an unbroken token intact and handles empty and short text", () => {
    expect(bionicChunks("")).toEqual([]);
    expect(bionicChunks(" A short reading. ")).toEqual([" A short reading. "]);
    const token = "界".repeat(10000);
    expect(bionicChunks(token)).toEqual([token]);
    expect(bionicChunks(`${token} next`)).toEqual([`${token} `, "next"]);
  });
  it("uses large-reading thresholds and accounts for explicit line breaks", () => {
    expect(isLargeReading(50_000, 100)).toBe(false);
    expect(isLargeReading(50_001, 10)).toBe(true);
    expect(isLargeReading(1000, 101)).toBe(true);
    expect(estimatedParagraphLines("One\nTwo\nThree")).toBe(3);
    expect(estimatedParagraphLines("x".repeat(116))).toBe(2);
  });
});
