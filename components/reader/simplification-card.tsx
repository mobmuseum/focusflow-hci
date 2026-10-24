"use client";
import { useId, useState } from "react";
import type { Simplification } from "@/components/reader/use-simplification";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
export function SimplificationCard({
  result,
  docId,
  onCancel,
  onRetry,
}: {
  result: Simplification;
  docId: string;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const [original, setOriginal] = useState(false);
  const [reported, setReported] = useState(false);
  const title = useId();
  return (
    <aside
      className="my-6 rounded-lg border bg-tint p-4 sm:p-5"
      aria-labelledby={title}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={title}
          className="flex items-center gap-2 text-sm font-semibold text-primary"
        >
          <Icon name="spark" />
          In simpler words
        </h2>
        <span className="rounded-full border bg-card px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          AI-generated
        </span>
      </div>
      <div className="mt-3 rounded-md border bg-card p-4 text-base leading-relaxed">
        <p
          aria-live="polite"
          aria-atomic="false"
          aria-busy={result.busy}
          className="whitespace-pre-wrap"
        >
          {result.output ||
            (result.busy
              ? "Simplifying your passage…"
              : "Your original text is still available.")}
        </p>
      </div>
      {result.error && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {result.error}
        </p>
      )}
      <p className="sr-only" role="status">
        {result.busy
          ? "Simplification in progress."
          : result.output && !result.error
            ? "Simplification ready."
            : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          aria-expanded={original}
          onClick={() => {
            setOriginal(!original);
            track("simplify_original_toggled", { docId, visible: !original });
          }}
        >
          {original ? "Hide original" : "Show original"}
        </Button>
        {result.busy ? (
          <Button variant="ghost" onClick={onCancel}>
            Stop simplifying
          </Button>
        ) : result.error ? (
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        ) : (
          <Button
            variant="ghost"
            disabled={reported}
            onClick={() => {
              setReported(true);
              track("simplify_reported", { docId });
            }}
          >
            {reported ? "Problem recorded" : "Report a problem"}
          </Button>
        )}
      </div>
      {original && (
        <blockquote className="mt-3 border-l-2 border-primary pl-4 text-base leading-relaxed">
          {result.original}
        </blockquote>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        AI can miss nuance. Compare with the original when something seems
        unclear.
      </p>
    </aside>
  );
}
