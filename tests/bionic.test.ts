import { describe, expect, it } from "vitest";
import { bionic } from "@/lib/bionic";
const restore = (text: string, intensity?: number) =>
  bionic(text, intensity)
    .map((s) => s.text)
    .join("");
describe("bionic reading segments", () => {
  it("bolds the leading portion at the requested intensity", () => {
    expect(bionic("Reading", 0.4)).toEqual([
      { text: "Rea", bold: true },
      { text: "ding", bold: false },
    ]);
    expect(bionic("Reading", 0)).toEqual([{ text: "Reading", bold: false }]);
    expect(bionic("Reading", 1)).toEqual([{ text: "Reading", bold: true }]);
  });
  it("preserves punctuation, hyphenation, apostrophes and whitespace", () => {
    const text = "  Task-switching isn’t easy…\n\t‘re-read’ (2026)!";
    expect(restore(text)).toBe(text);
    expect(
      bionic("task-switching")
        .filter((s) => s.bold)
        .map((s) => s.text),
    ).toEqual(["ta", "switc"]);
    expect(bionic("...! 123")).toEqual([{ text: "...! 123", bold: false }]);
  });
  it("passes non-Latin scripts and emoji through without splitting them", () => {
    const text = "اردو العربية 中文 日本語 हिन्दी 👩🏽‍🎓";
    expect(bionic(text)).toEqual([{ text, bold: false }]);
    expect(restore("Read اردو and 日本語 👩🏽‍🎓")).toBe("Read اردو and 日本語 👩🏽‍🎓");
  });
  it("does not separate a combining mark from its Latin letter", () => {
    expect(bionic("e\u0301lan", 0.25)[0]).toEqual({
      text: "e\u0301",
      bold: true,
    });
  });
  it("handles empty text and invalid or out-of-range intensities", () => {
    expect(bionic("")).toEqual([]);
    expect(bionic("abc", -1)).toEqual([{ text: "abc", bold: false }]);
    expect(bionic("abc", 9)).toEqual([{ text: "abc", bold: true }]);
    expect(restore("abc", NaN)).toBe("abc");
  });
  it("round-trips a long document at every intensity", () => {
    const text = "Working memory: task-switching, café. اردو\n".repeat(300);
    for (const intensity of [0, 0.1, 0.45, 0.8, 1])
      expect(restore(text, intensity)).toBe(text);
  });
  it("handles an import-sized unbroken token with only two output segments", () => {
    const text = "a".repeat(1_000_000);
    const segments = bionic(text, 0.45);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual({ text: "a".repeat(450_000), bold: true });
    expect(segments.map((segment) => segment.text).join("")).toBe(text);
  });
  it("counts combining sequences as graphemes in a long Latin token", () => {
    const text = "e\u0301".repeat(10000);
    expect(bionic(text, 0.25)).toEqual([
      { text: "e\u0301".repeat(2500), bold: true },
      { text: "e\u0301".repeat(7500), bold: false },
    ]);
  });
});
