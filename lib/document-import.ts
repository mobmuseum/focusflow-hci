import { MAX_CHARACTERS, MAX_FILE_BYTES } from "@/lib/documents";
import type { DocumentFormat } from "@/lib/models";
export class ImportError extends Error {
  constructor(
    public code: "empty" | "unsupported" | "too_large" | "parse",
    message: string,
  ) {
    super(message);
  }
}
export function fileFormat(name: string): Exclude<DocumentFormat, "paste"> {
  const extension = name.split(".").at(-1)?.toLowerCase();
  if (extension !== "txt" && extension !== "md" && extension !== "pdf")
    throw new ImportError("unsupported", "Choose a .txt, .md or PDF file.");
  return extension;
}
export function validateImportedText(text: string) {
  if (!text.trim())
    throw new ImportError(
      "empty",
      "No readable text was found. For scanned PDFs, use OCR first or paste the text.",
    );
  if (text.length > MAX_CHARACTERS)
    throw new ImportError(
      "too_large",
      "This document is too long. Import a section of up to one million characters.",
    );
}
/** PDF text items can include marked-content records. Those are deliberately ignored. */
export function textFromPdfItems(items: unknown[]): string {
  let result = "";
  let previousY: number | undefined;
  let previousHeight = 12;
  for (const item of items) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("str" in item) ||
      typeof item.str !== "string"
    )
      continue;
    const value = item as {
      str: string;
      hasEOL?: boolean;
      transform?: number[];
      height?: number;
    };
    const y = value.transform?.[5];
    if (
      previousY !== undefined &&
      y !== undefined &&
      Math.abs(y - previousY) > previousHeight * 2
    )
      result += "\n\n";
    result += value.str + (value.hasEOL ? "\n" : " ");
    if (y !== undefined) previousY = y;
    previousHeight = Math.max(8, value.height || previousHeight);
  }
  return result.trim();
}
export async function importFile(
  file: File,
  onProgress: (message: string) => void,
) {
  const format = fileFormat(file.name);
  if (file.size > MAX_FILE_BYTES)
    throw new ImportError("too_large", "Choose a file smaller than 25 MB.");
  if (format !== "pdf") {
    const text = await file.text();
    validateImportedText(text);
    return { format, text, pageCount: 1 };
  }
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    disableFontFace: true,
  });
  task.onPassword = () => {
    void task.destroy();
  };
  try {
    const document = await task.promise;
    if (document.numPages > 500)
      throw new ImportError(
        "too_large",
        "Import a section with at most 500 pages.",
      );
    const pages: string[] = [];
    let characters = 0;
    for (let pageIndex = 1; pageIndex <= document.numPages; pageIndex++) {
      onProgress(`Extracting page ${pageIndex} of ${document.numPages}…`);
      const page = await document.getPage(pageIndex);
      const text = textFromPdfItems((await page.getTextContent()).items);
      characters += text.length;
      if (characters > MAX_CHARACTERS)
        throw new ImportError(
          "too_large",
          "Import a shorter section of this PDF.",
        );
      pages.push(text);
      page.cleanup();
    }
    const text = pages.join("\n\n");
    validateImportedText(text);
    return { format, text, pageCount: document.numPages };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(
      "parse",
      "This PDF could not be read. Check that it is not password-protected or try pasting its text.",
    );
  } finally {
    void task.destroy().catch(() => {});
  }
}
