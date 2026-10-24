"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  importFile,
  ImportError,
  validateImportedText,
} from "@/lib/document-import";
import { MAX_CHARACTERS, type DocumentInput } from "@/lib/documents";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { DocumentFormat } from "@/lib/models";
export function DocumentImport() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  async function save(input: DocumentInput) {
    setProgress("Saving your reading…");
    const response = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error);
    }
    const document: { id: string; paragraphs: number; sentences: number } =
      await response.json();
    track("document_imported", {
      docId: document.id,
      format: input.format,
      characters: input.text.length,
      paragraphs: document.paragraphs,
      sentences: document.sentences,
      pages: input.pageCount,
    });
    router.push(`/read/${document.id}`);
    router.refresh();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const text = String(form.get("text"));
    try {
      validateImportedText(text);
      setProgress("Preparing your reading…");
      await save({
        title: String(form.get("title")).trim(),
        text,
        format: "paste",
        pageCount: 1,
      });
    } catch (cause) {
      showError(cause, "paste");
    }
  }
  function showError(cause: unknown, format: DocumentFormat) {
    setError(
      cause instanceof Error
        ? cause.message
        : "Your document could not be imported. Please try again.",
    );
    track("import_failed", {
      format,
      code: cause instanceof ImportError ? cause.code : "network",
    });
    setBusy(false);
    setProgress("");
  }
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setProgress("Opening your file…");
    try {
      const imported = await importFile(file, setProgress);
      await save({
        ...imported,
        title:
          file.name.replace(/\.[^.]+$/, "").slice(0, 160) || "Untitled reading",
      });
    } catch (cause) {
      showError(
        cause,
        file.name.toLowerCase().endsWith(".pdf")
          ? "pdf"
          : file.name.toLowerCase().endsWith(".md")
            ? "md"
            : "txt",
      );
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  return (
    <section
      className="panel p-6 sm:p-8"
      aria-labelledby="import-title"
      aria-busy={busy}
    >
      <div className="mb-5 flex items-center gap-3">
        <Icon name="upload" className="text-primary" />
        <h2 id="import-title" className="text-xl font-bold">
          Bring something to read
        </h2>
      </div>
      <form method="post" onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-semibold">
          Document title
          <input
            className="field mt-2"
            name="title"
            placeholder="e.g. Cognitive psychology · Chapter 2"
            maxLength={160}
            required
            disabled={busy || !ready}
          />
        </label>
        <label className="block text-sm font-semibold">
          Paste your text
          <textarea
            className="field mt-2 min-h-52 resize-y font-normal leading-relaxed"
            name="text"
            placeholder="An article, lecture notes, or a passage you’d like to spend time with…"
            maxLength={MAX_CHARACTERS}
            required
            disabled={busy || !ready}
          />
        </label>
        <Button disabled={busy || !ready} className="w-full">
          Open in reader
          <Icon name="arrow" />
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or choose a file
        <span className="h-px flex-1 bg-border" />
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a document file"
        disabled={busy || !ready}
        onChange={(event) => void upload(event.target.files?.[0])}
      />
      <Button
        variant="outline"
        className="w-full border-dashed py-6"
        disabled={busy || !ready}
        onClick={() => fileInput.current?.click()}
      >
        <Icon name="file" />
        Choose .txt, .md or PDF
      </Button>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        Up to 25 MB · Text-based PDFs · Markdown opens as plain text
      </p>
      <p role="status" className="mt-3 text-sm text-secondary">
        {progress}
      </p>
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    </section>
  );
}
