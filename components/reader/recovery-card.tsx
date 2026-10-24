"use client";
import { useEffect, useRef, useState } from "react";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { track } from "@/lib/telemetry";
import type { ReadingDocument } from "@/lib/models";
import {
  recoveryExcerpt,
  summarySchema,
  type ReadingAnchor,
  type ReadingSummary,
} from "@/lib/recovery";
import { useSessionStore } from "@/stores/session";

export function ReadingRecovery({ document }: { document: ReadingDocument }) {
  const adaptive = useAdaptive();
  const returned = adaptive.activity.returned;
  const [card, setCard] = useState<{
    anchor: ReadingAnchor;
    reason: "break" | "away";
  } | null>(null);
  const consumed = useRef(0);
  useEffect(() => {
    useSessionStore.setState({
      recoveryAvailable:
        !!card && adaptive.enabled && adaptive.preferences.recovery,
    });
    return () => {
      useSessionStore.setState({ recoveryAvailable: false });
    };
  }, [card, adaptive.enabled, adaptive.preferences.recovery]);
  useEffect(() => {
    if (
      !adaptive.enabled ||
      !adaptive.preferences.recovery ||
      !returned ||
      consumed.current === returned.id
    )
      return;
    consumed.current = returned.id;
    if (returned.anchor?.docId !== document.id) return;
    setCard({ anchor: returned.anchor, reason: returned.reason });
    track("recovery_shown", { ...returned.anchor, reason: returned.reason });
  }, [adaptive.enabled, adaptive.preferences.recovery, returned, document.id]);
  if (!adaptive.enabled || !adaptive.preferences.recovery || !card) return null;
  return (
    <RecoveryCard
      key={`${card.anchor.paragraphIndex}-${card.anchor.sentenceIndex}-${returned?.id}`}
      document={document}
      anchor={card.anchor}
      onClose={() => setCard(null)}
    />
  );
}
function RecoveryCard({
  document,
  anchor,
  onClose,
}: {
  document: ReadingDocument;
  anchor: ReadingAnchor;
  onClose: () => void;
}) {
  const excerpt = recoveryExcerpt(document, anchor);
  const [summary, setSummary] = useState<ReadingSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  if (!excerpt) return null;
  async function generate() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    track("summary_requested", { docId: document.id });
    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(anchor),
        signal: abort.signal,
      });
      if (!response.ok) {
        track("summary_failed", {
          docId: document.id,
          code: response.status === 429 ? "rate_limit" : "unavailable",
        });
        setError(
          response.status === 429
            ? "The AI request limit was reached. Wait a minute, then try again."
            : "AI takeaways are unavailable. You can still resume at your saved place.",
        );
        return;
      }
      const result = (await response.json()) as {
        summary: unknown;
        cached: boolean;
      };
      setSummary(summarySchema.parse(result.summary));
      track("summary_completed", { docId: document.id, cached: result.cached });
    } catch {
      if (!abort.signal.aborted)
        setError("AI takeaways could not load. Try again, or resume reading.");
      track("summary_failed", {
        docId: document.id,
        code: abort.signal.aborted ? "cancelled" : "network",
      });
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  function resume(previous = false) {
    const position = previous
      ? {
          ...anchor,
          paragraphIndex: Math.max(0, anchor.paragraphIndex - 1),
          sentenceIndex: 0,
          granularity: "paragraph" as const,
        }
      : anchor;
    onClose();
    // Let the inline card leave the layout before restoring the exact reading unit.
    requestAnimationFrame(() =>
      useSessionStore.getState().requestResume(position),
    );
    track("recovery_action", {
      docId: document.id,
      action: previous ? "previous" : "resume",
    });
  }
  return (
    <section
      id="reading-recovery"
      tabIndex={-1}
      className="panel mx-auto mb-6 max-w-4xl scroll-mt-24 border-t-4 border-t-primary p-5 sm:p-7"
      aria-labelledby="recovery-title"
    >
      <p className="eyebrow text-secondary">A gentle return</p>
      <h2
        id="recovery-title"
        className="mt-2 text-xl font-bold"
        aria-live="polite"
      >
        Welcome back. Here is where you left off.
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Paragraph {anchor.paragraphIndex + 1} of {document.paragraphs.length}
        {anchor.granularity === "sentence"
          ? ` · Sentence ${anchor.sentenceIndex + 1}`
          : ""}
        {excerpt.paragraph.page ? ` · Page ${excerpt.paragraph.page}` : ""}
      </p>
      <blockquote
        tabIndex={0}
        aria-label="Saved passage"
        className="mt-4 max-h-48 overflow-y-auto rounded-md border-l-4 border-primary bg-tint p-4 leading-relaxed [overflow-wrap:anywhere]"
      >
        {anchor.granularity === "paragraph"
          ? excerpt.paragraph.text
          : excerpt.sentence.text}
      </blockquote>
      <details
        className="mt-3 text-sm"
        onToggle={(event) => {
          if (event.currentTarget.open)
            track("recovery_action", {
              docId: document.id,
              action: "original",
            });
        }}
      >
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">
          Show original paragraph
        </summary>
        <p
          tabIndex={0}
          aria-label="Original paragraph"
          className="max-h-56 overflow-y-auto whitespace-pre-line rounded-md border p-4 leading-relaxed [overflow-wrap:anywhere]"
        >
          {excerpt.paragraph.text}
        </p>
      </details>
      <div className="mt-3 rounded-md border p-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Icon name="spark" />
          Reading takeaways · AI-generated
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Optional recap from up to 12,000 characters ending at your place. Only
          this excerpt is sent to Google when you request it. AI may miss
          details; check the original.
        </p>
        <div aria-live="polite" aria-atomic="true" className="mt-3">
          {busy && <p className="text-sm">Preparing takeaways…</p>}
          {summary && (
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed [overflow-wrap:anywhere]">
              {summary.takeaways.map((takeaway, index) => (
                <li key={index}>{takeaway}</li>
              ))}
            </ul>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        {!summary && (
          <Button
            variant="outline"
            className="mt-3"
            disabled={busy}
            onClick={() => void generate()}
          >
            {error ? "Retry AI takeaways" : "Generate AI takeaways"}
          </Button>
        )}
        {busy && (
          <Button
            variant="ghost"
            className="mt-3"
            onClick={() => {
              controller.current?.abort();
            }}
          >
            Cancel AI request
          </Button>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => resume()}>Resume reading</Button>
        <Button
          variant="outline"
          disabled={anchor.paragraphIndex === 0}
          onClick={() => resume(true)}
        >
          Review previous paragraph
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            track("recovery_action", { docId: document.id, action: "dismiss" });
            onClose();
          }}
        >
          Dismiss card
        </Button>
      </div>
    </section>
  );
}
