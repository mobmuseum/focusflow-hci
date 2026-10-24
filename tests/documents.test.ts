import { describe, it, expect } from "vitest";
import {
  createDocument,
  documentInputSchema,
  segmentDocument,
} from "@/lib/documents";
import {
  fileFormat,
  textFromPdfItems,
  validateImportedText,
} from "@/lib/document-import";
describe("document import", () => {
  it("segments paragraphs and sentences with stable IDs", () => {
    const paragraphs = segmentDocument(
      "First sentence. Another thought!\r\n\r\nSecond paragraph.",
    );
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.sentences).toHaveLength(2);
    expect(paragraphs[1]?.id).toBe("p-1");
    expect(paragraphs[0]?.sentences.map((s) => s.text).join("")).toBe(
      paragraphs[0]?.text,
    );
  });
  it("preserves scripts, symbols and literal markup", () => {
    expect(
      segmentDocument("اردو متن۔\n\n<script>alert(1)</script> + ∑")[1]?.text,
    ).toBe("<script>alert(1)</script> + ∑");
    expect(segmentDocument(" \n\t")).toEqual([]);
  });
  it("rejects empty and oversized documents and unsupported types", () => {
    expect(() => validateImportedText("  ")).toThrow();
    expect(() => validateImportedText("x".repeat(1_000_001))).toThrow();
    expect(fileFormat("PAPER.PDF")).toBe("pdf");
    expect(() => fileFormat("book.docx")).toThrow();
    expect(
      documentInputSchema.safeParse({ title: "A", format: "paste", text: " " })
        .success,
    ).toBe(false);
  });
  it("extracts PDF text items and preserves paragraph gaps", () => {
    expect(
      textFromPdfItems([
        {
          str: "Hello.",
          hasEOL: true,
          transform: [1, 0, 0, 1, 0, 100],
          height: 10,
        },
        { type: "beginMarkedContent" },
        {
          str: "Next.",
          hasEOL: true,
          transform: [1, 0, 0, 1, 0, 60],
          height: 10,
        },
      ]),
    ).toBe("Hello.\n\n\nNext.");
  });
  it("handles a 20-page equivalent without discarding the end", () => {
    const document = createDocument({
      title: "Long PDF",
      format: "pdf",
      text: Array.from(
        { length: 20 },
        (_, i) =>
          `Page ${i + 1}. ` +
          "Working memory has a limited capacity. ".repeat(60),
      ).join("\n\n"),
      pageCount: 20,
    });
    expect(document.paragraphs).toHaveLength(20);
    expect(document.paragraphs.at(-1)?.text).toContain("Page 20.");
  });
});
