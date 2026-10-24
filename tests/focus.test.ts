import { it, expect } from "vitest";
import { focusUnits, clampFocus } from "@/lib/focus";
import { segmentDocument } from "@/lib/documents";
it("keeps sentence units mapped to their source paragraph", () => {
  const paragraphs = segmentDocument("First. Second.\n\nThird.");
  expect(focusUnits(paragraphs, "paragraph")).toHaveLength(2);
  expect(
    focusUnits(paragraphs, "sentence").map((u) => u.paragraphIndex),
  ).toEqual([0, 0, 1]);
});
it("clamps navigation at the document boundaries", () => {
  expect(clampFocus(-1, 3)).toBe(0);
  expect(clampFocus(10, 3)).toBe(2);
  expect(clampFocus(0, 0)).toBe(0);
});
