"use client";
import { useState, type FormEvent } from "react";
import { importFile } from "@/lib/document-import";
import { sharedReadingSchema, type SharedQuizReview } from "@/lib/study-quiz";
import { studyRequest } from "@/lib/study-client";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import type { DocumentFormat } from "@/lib/models";

export function ReadingUpload({
  target,
  onUploaded,
  initialTitle = "",
}: {
  target?: { id: string; version: number };
  onUploaded: (quiz: SharedQuizReview) => void;
  initialTitle?: string;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<DocumentFormat>("paste");
  const [pageCount, setPageCount] = useState(1);
  const [reusable, setReusable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  async function upload(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setProgress("");
    try {
      const reading = sharedReadingSchema.parse({
        title,
        source,
        format,
        pageCount,
      });
      const result = await studyRequest<{ quiz: SharedQuizReview }>(
        "/api/study/researcher/quiz-library",
        "POST",
        { action: "reading", reusable, reading, ...(target ? { target } : {}) },
      );
      track("study_researcher_action", { action: "upload_study_reading" });
      setTitle("");
      setSource("");
      setReusable(false);
      setFormat("paste");
      setPageCount(1);
      setProgress("Reading saved. Prepare its quiz and approve when ready.");
      onUploaded(result.quiz);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The reading could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => void upload(event)}
      className="mt-4 space-y-4"
      aria-label={
        target ? "Attach matching reading" : "Upload shared study reading"
      }
    >
      <p className="text-sm text-muted-foreground">
        Upload a text, Markdown or text-based PDF file, or paste the passage.
        Shared study readings must contain 100–20,000 characters. Check the
        extracted text before saving.
      </p>
      <label className="block text-sm font-semibold">
        Reading file
        <input
          type="file"
          accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
          className="field mt-2"
          disabled={busy}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const input = event.target;
            setBusy(true);
            setError("");
            setReusable(false);
            setProgress("Opening reading…");
            try {
              const imported = await importFile(file, setProgress);
              if (imported.text.length < 100 || imported.text.length > 20000)
                throw new Error(
                  "Choose a reading with 100–20,000 characters, or paste a shorter section.",
                );
              setSource(imported.text);
              setFormat(imported.format);
              setPageCount(imported.pageCount);
              setTitle(
                file.name.replace(/\.[^.]+$/, "").slice(0, 120) ||
                  "Study reading",
              );
              setProgress(
                "Reading extracted. Check the title and text before saving.",
              );
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "The reading could not be imported.",
              );
            } finally {
              input.value = "";
              setBusy(false);
            }
          }}
        />
      </label>
      <label className="block text-sm font-semibold">
        Study reading title
        <input
          className="field mt-2 font-normal"
          maxLength={120}
          required
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="block text-sm font-semibold">
        Study reading text
        <textarea
          className="field mt-2 min-h-52 font-normal"
          minLength={100}
          maxLength={20000}
          required
          disabled={busy}
          value={source}
          onChange={(event) => {
            setSource(event.target.value);
            setReusable(false);
            setFormat("paste");
            setPageCount(1);
          }}
        />
      </label>
      <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
        <input
          type="checkbox"
          checked={reusable}
          disabled={busy}
          required
          onChange={(event) => setReusable(event.target.checked)}
          className="mt-1 h-5 w-5 shrink-0 accent-primary"
        />
        I have permission to share this reading with study participants. It
        contains no private participant information.
      </label>
      <Button disabled={busy || !reusable}>
        {target ? "Attach reading to quiz" : "Save shared reading"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="text-sm text-secondary">
        {progress}
      </p>
    </form>
  );
}
