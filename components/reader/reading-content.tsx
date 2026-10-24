"use client";
import { Fragment, useId, useMemo } from "react";
import type { ReadingDocument } from "@/lib/models";
import { cn } from "@/lib/utils";
import { conditionPolicy } from "@/lib/condition";
import { readerStyle } from "@/lib/reader-style";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { BionicText } from "@/components/reader/bionic-text";
import { useLineFocus } from "@/components/reader/use-line-focus";
import { useSimplification } from "@/components/reader/use-simplification";
import { SimplificationCard } from "@/components/reader/simplification-card";
import { ParagraphSimplifyButton } from "@/components/reader/paragraph-simplify-button";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDensity } from "@/components/adaptive/adaptive-provider";
import { useReaderRecovery } from "@/components/reader/use-reader-recovery";

export function ReadingContent({
  document,
  initialParagraphIndex,
}: {
  document: ReadingDocument;
  initialParagraphIndex: number;
}) {
  const { identity } = useApp();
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
  return (
    <>
      {enabled && (
        <div className="mb-5 rounded-md border bg-muted px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              className="px-2"
              disabled={focus.activeIndex === 0}
              aria-label="Focus previous unit"
              onClick={() =>
                focus.move(focus.activeIndex - 1, "keyboard", true)
              }
            >
              <Icon name="back" />
            </Button>
            <p
              className="text-center text-sm"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {settings.granularity === "paragraph" ? "Paragraph" : "Sentence"}{" "}
              {focus.activeIndex + 1} of {focus.units.length}
            </p>
            <Button
              variant="ghost"
              className="px-2"
              disabled={focus.activeIndex >= focus.units.length - 1}
              aria-label="Focus next unit"
              onClick={() =>
                focus.move(focus.activeIndex + 1, "keyboard", true)
              }
            >
              <Icon name="arrow" />
            </Button>
          </div>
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
      <div
        ref={focus.container}
        role="region"
        aria-label="Reading text"
        aria-describedby={enabled ? hintId : undefined}
        tabIndex={enabled || policy.recovery ? 0 : undefined}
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
          const index =
            settings.granularity === "paragraph" ? pIndex : undefined;
          const current = enabled && paragraph.id === activeId;
          return (
            <Fragment key={paragraph.id}>
              <div
                className={cn(
                  "mb-6",
                  policy.simplify &&
                    enabled &&
                    "grid grid-cols-[minmax(0,1fr)_2.75rem] items-start gap-1 sm:gap-2",
                )}
              >
                <p
                  data-paragraph-index={pIndex}
                  data-focus-index={enabled ? index : undefined}
                  data-focus-active={current ? "true" : undefined}
                  aria-current={current ? "true" : undefined}
                  className={cn(
                    "whitespace-pre-line border-l-[3px] border-transparent px-3 py-3 [scroll-margin-top:12rem] sm:px-4",
                    enabled &&
                      settings.granularity === "paragraph" &&
                      (current
                        ? "rounded-r-md border-primary bg-tint text-foreground"
                        : density === "full"
                          ? "text-foreground"
                          : "text-muted-foreground"),
                  )}
                >
                  {settings.granularity === "sentence" && enabled ? (
                    paragraph.sentences.map((sentence) => {
                      const active = activeId === sentence.id;
                      return (
                        <span
                          key={sentence.id}
                          data-focus-index={indexById.get(sentence.id)}
                          data-focus-active={active ? "true" : undefined}
                          aria-current={active ? "true" : undefined}
                          className={cn(
                            "[scroll-margin-top:12rem]",
                            active
                              ? "rounded-sm bg-tint text-foreground underline decoration-primary decoration-2 underline-offset-4"
                              : density === "full"
                                ? "text-foreground"
                                : "text-muted-foreground",
                          )}
                        >
                          <BionicText
                            text={sentence.text}
                            enabled={policy.bionic && settings.bionic}
                            intensity={settings.intensity}
                          />
                        </span>
                      );
                    })
                  ) : (
                    <BionicText
                      text={paragraph.text}
                      enabled={policy.bionic && settings.bionic}
                      intensity={settings.intensity}
                    />
                  )}
                </p>
                {policy.simplify && enabled && paragraphIndex === pIndex && (
                  <ParagraphSimplifyButton
                    paragraphIndex={pIndex}
                    busy={!!simplify.result?.busy}
                    tooLong={paragraph.text.length > 6000}
                    onSimplify={() =>
                      void simplify.request(paragraph.text, pIndex)
                    }
                  />
                )}
              </div>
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
