"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import type { ReadingDocument } from "@/lib/models";
import { conditionPolicy } from "@/lib/condition";
import { track } from "@/lib/telemetry";
import { useApp } from "@/components/app-provider";
import { TypographyControls } from "@/components/reader/typography-controls";
import { ReaderTools } from "@/components/reader/reader-tools";
import { BionicControls } from "@/components/reader/bionic-controls";
import { FocusControls } from "@/components/reader/focus-controls";
import { ReadingContent } from "@/components/reader/reading-content";
import { Icon } from "@/components/ui/icon";
import { useSessionStore } from "@/stores/session";
import { FocusModeToggle } from "@/components/focus-mode-toggle";
import { useDensity } from "@/components/adaptive/adaptive-provider";
import { ReadingRecovery } from "@/components/reader/recovery-card";
export function ReaderWorkspace({
  document,
  initialParagraphIndex = 0,
}: {
  document: ReadingDocument;
  initialParagraphIndex?: number;
}) {
  const { identity } = useApp();
  const policy = conditionPolicy(identity.participant.condition);
  const focusMode = useSessionStore((state) => state.focusMode);
  const focused = policy.focusMode && focusMode;
  const density = useDensity();
  const opened = useRef("");
  useEffect(() => {
    if (opened.current !== document.id) {
      track("document_opened", { docId: document.id });
      opened.current = document.id;
    }
  }, [document.id]);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-[1440px] px-4 py-6 pb-28 sm:px-8 lg:px-10 lg:py-8"
    >
      {!focused && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-primary"
          >
            <Icon name="back" />
            My documents
          </Link>
          <span className="rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground">
            {policy.typography ? "Reading workspace" : "Plain reader"}
          </span>
          <FocusModeToggle page="reader" />
        </div>
      )}
      <ReadingRecovery document={document} />
      <div
        className={
          policy.typography && !focused && density === "full"
            ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:gap-8"
            : "mx-auto max-w-4xl"
        }
      >
        <article
          className="panel min-w-0 p-5 sm:p-9 lg:px-12 lg:py-10"
          aria-labelledby="document-title"
        >
          <header className="mx-auto mb-8 max-w-[64ch] border-b pb-7">
            <p className="eyebrow text-primary">
              {document.format === "pdf"
                ? `${document.pageCount}-page PDF`
                : "Your reading"}
            </p>
            <h1
              id="document-title"
              className="mt-4 break-words text-3xl font-bold leading-snug tracking-tight sm:text-[34px]"
            >
              {document.title}
            </h1>
            <p className="mt-3 text-sm text-muted-foreground">
              About {Math.max(1, Math.ceil(document.characterCount / 1200))} min
              to read · Take the time you need
            </p>
          </header>
          <ReadingContent
            key={document.id}
            document={document}
            initialParagraphIndex={initialParagraphIndex}
          />
          {!focused && (
            <footer className="mx-auto mt-10 flex max-w-[64ch] items-center justify-between gap-3 border-t pt-5 text-sm text-muted-foreground">
              <span>End of document</span>
              <Link
                href="/dashboard"
                className="inline-flex min-h-11 items-center gap-2 text-primary"
              >
                Back to documents
                <Icon name="arrow" />
              </Link>
            </footer>
          )}
        </article>
        {policy.typography && !focused && density === "full" && (
          <ReaderTools>
            <BionicControls />
            <FocusControls />
            <TypographyControls compact />
          </ReaderTools>
        )}
        {policy.typography && !focused && density !== "full" && (
          <details className="panel mx-auto mt-5 w-full max-w-4xl p-5">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
              Expand reading aids
            </summary>
            <div className="mt-4 space-y-5">
              <BionicControls />
              <FocusControls />
              <TypographyControls compact />
            </div>
          </details>
        )}
      </div>
    </main>
  );
}
