"use client";
import { Fragment, useId, useMemo } from "react";
import type { ReadingDocument } from "@/lib/models";
import { cn } from "@/lib/utils";
import { conditionPolicy } from "@/lib/condition";
import { readerStyle } from "@/lib/reader-style";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { useLineFocus } from "@/components/reader/use-line-focus";
import { useSimplification } from "@/components/reader/use-simplification";
import { SimplificationCard } from "@/components/reader/simplification-card";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDensity } from "@/components/adaptive/adaptive-provider";
import { useReaderRecovery } from "@/components/reader/use-reader-recovery";
import { ReaderViewport } from "@/components/reader/reader-viewport";
import { ReadingParagraph } from "@/components/reader/reading-paragraph";
import { isLargeReading } from "@/lib/reader-rendering";

export function ReadingContent({
  document,
  initialParagraphIndex,
}: {
  document: ReadingDocument;
  initialParagraphIndex: number;
}) {
  const { identity, ready } = useApp();
  const settings = useReaderSettings();
  const policy = conditionPolicy(identity.participant.condition);
  const density = useDensity();
  const enabled = policy.lineFocus && settings.lineFocus;
  const focus = useLineFocus(
    document,
    settings.granularity,
    enabled,
    initialParagraphIndex,
  );
  useReaderRecovery(
    document,
    focus.container,
    policy.recovery,
    enabled,
    settings.granularity,
    initialParagraphIndex,
    focus.move,
  );
  const simplify = useSimplification(
    document,
    focus.container,
    policy.simplify,
  );
  const indexById = useMemo(
    () => new Map(focus.units.map((unit, index) => [unit.id, index])),
    [focus.units],
  );
  const hintId = useId();
  const activeId = focus.units[focus.activeIndex]?.id;
  const paragraphIndex = focus.units[focus.activeIndex]?.paragraphIndex ?? 0;
  const large = isLargeReading(
    document.characterCount,
    document.paragraphs.length,
  );
  return (
    <>
      {enabled && (
        <div className="mb-5 rounded-md border bg-muted px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              className="px-2"
              aria-disabled={focus.activeIndex === 0}
              aria-label="Focus previous unit"
              onClick={() =>
                focus.activeIndex > 0 &&
                focus.move(focus.activeIndex - 1, "keyboard", true)
              }
            >
              <Icon name="back" />
            </Button>
            <p className="text-center text-sm" aria-live="off">
              {settings.granularity === "paragraph" ? "Paragraph" : "Sentence"}{" "}
              {focus.activeIndex + 1} of {focus.units.length}
            </p>
            <Button
              variant="ghost"
              className="px-2"
              aria-disabled={focus.activeIndex >= focus.units.length - 1}
              aria-label="Focus next unit"
              onClick={() =>
                focus.activeIndex < focus.units.length - 1 &&
                focus.move(focus.activeIndex + 1, "keyboard", true)
              }
            >
              <Icon name="arrow" />
            </Button>
          </div>
          <p className="sr-only" role="status">
            {focus.announcement}
          </p>
          <p
            id={hintId}
            className="pb-1 text-center text-xs text-muted-foreground"
          >
            Click text, use arrow keys in the reading area, or scroll.
          </p>
        </div>
      )}
      {policy.simplify && (
        <p className="mb-5 flex items-start gap-2 border-b pb-4 text-xs leading-relaxed text-muted-foreground">
          <Icon name="spark" className="shrink-0" />
          {enabled
            ? "Use the sparkle beside the highlighted paragraph for a simpler explanation, or select a passage of up to 6,000 characters."
            : "Select a passage of up to 6,000 characters for a simpler explanation."}
        </p>
      )}
      <ReaderViewport>
        <div
          ref={focus.container}
          role="region"
          aria-label="Reading text"
          aria-describedby={enabled ? hintId : undefined}
          tabIndex={0}
          data-reader-ready={ready ? "true" : "false"}
          data-reader-density={density}
          className={cn(
            "reader-copy mx-auto rounded-md",
            density === "minimal"
              ? "max-w-[52ch]"
              : density === "reduced"
                ? "max-w-[58ch]"
                : "max-w-[64ch]",
          )}
          style={readerStyle(settings, identity.participant.condition)}
        >
          {document.paragraphs.map((paragraph, pIndex) => {
            return (
              <Fragment key={paragraph.id}>
                <ReadingParagraph
                  paragraph={paragraph}
                  index={pIndex}
                  settings={settings}
                  density={density}
                  lineFocus={enabled}
                  bionic={policy.bionic && settings.bionic}
                  simplify={policy.simplify}
                  active={enabled && paragraphIndex === pIndex}
                  activeSentenceId={
                    paragraphIndex === pIndex ? activeId : undefined
                  }
                  indexById={indexById}
                  virtualized={large}
                  initiallyReady={
                    !large || Math.abs(pIndex - initialParagraphIndex) <= 1
                  }
                  busy={!!simplify.result?.busy && paragraphIndex === pIndex}
                  onSimplify={simplify.request}
                />
                {simplify.result?.paragraphIndex === pIndex && (
                  <SimplificationCard
                    key={simplify.result.original}
                    result={simplify.result}
                    docId={document.id}
                    onCancel={simplify.cancel}
                    onRetry={() => {
                      if (simplify.result)
                        void simplify.request(
                          simplify.result.original,
                          simplify.result.paragraphIndex,
                        );
                    }}
                  />
                )}
              </Fragment>
            );
          })}
        </div>
      </ReaderViewport>
      {simplify.selected && (
        <div
          role="group"
          aria-label="Selected passage tools"
          className="fixed z-40 rounded-md border bg-card p-1.5 shadow-calm"
          style={{ left: simplify.selected.left, top: simplify.selected.top }}
        >
          <Button
            onMouseDown={(event) => event.preventDefault()}
            disabled={!!simplify.result?.busy}
            onClick={() => {
              if (simplify.selected)
                void simplify.request(
                  simplify.selected.text,
                  simplify.selected.paragraphIndex,
                );
            }}
          >
            <Icon name="spark" />
            Simplify selected text
          </Button>
        </div>
      )}
      {focus.positionError && (
        <p role="status" className="mt-4 text-xs text-muted-foreground">
          Your reading position could not be saved. Your document is still
          available.
        </p>
      )}
    </>
  );
}
