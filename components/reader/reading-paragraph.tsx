"use client";
import { memo, type CSSProperties } from "react";
import type { Paragraph } from "@/lib/models";
import type { ReaderSettings } from "@/lib/settings";
import type { Density } from "@/lib/adaptive-engine";
import { estimatedParagraphLines } from "@/lib/reader-rendering";
import { cn } from "@/lib/utils";
import { BionicText } from "@/components/reader/bionic-text";
import { ParagraphSimplifyButton } from "@/components/reader/paragraph-simplify-button";
import { useDeferredFormatting } from "@/components/reader/reader-viewport";

export const ReadingParagraph = memo(function ReadingParagraph({
  paragraph,
  index,
  settings,
  density,
  lineFocus,
  bionic,
  simplify,
  active,
  activeSentenceId,
  indexById,
  virtualized,
  initiallyReady,
  busy,
  onSimplify,
}: {
  paragraph: Paragraph;
  index: number;
  settings: ReaderSettings;
  density: Density;
  lineFocus: boolean;
  bionic: boolean;
  simplify: boolean;
  active: boolean;
  activeSentenceId?: string;
  indexById: Map<string, number>;
  virtualized: boolean;
  initiallyReady: boolean;
  busy: boolean;
  onSimplify: (text: string, paragraphIndex: number) => Promise<void>;
}) {
  const { ref, ready } = useDeferredFormatting<HTMLDivElement>(initiallyReady);
  const paragraphFocus = lineFocus && settings.granularity === "paragraph";
  return (
    <div
      ref={ref}
      data-reader-paragraph={index}
      className={cn(
        "mb-6",
        virtualized && !active && "reader-virtual-block",
        simplify &&
          lineFocus &&
          "grid grid-cols-[minmax(0,1fr)_2.75rem] items-start gap-1 sm:gap-2",
      )}
      style={
        virtualized
          ? ({
              "--paragraph-lines": estimatedParagraphLines(paragraph.text),
            } as CSSProperties)
          : undefined
      }
    >
      <p
        data-paragraph-index={index}
        data-focus-index={paragraphFocus ? index : undefined}
        data-focus-active={paragraphFocus && active ? "true" : undefined}
        aria-current={paragraphFocus && active ? "true" : undefined}
        className={cn(
          "whitespace-pre-line border-l-[3px] border-transparent px-3 py-3 [scroll-margin-top:1rem] sm:px-4",
          paragraphFocus &&
            (active
              ? "rounded-r-md border-primary bg-tint text-foreground"
              : density === "full"
                ? "text-foreground"
                : "text-muted-foreground"),
        )}
      >
        {settings.granularity === "sentence" && lineFocus ? (
          paragraph.sentences.map((sentence) => {
            const current = activeSentenceId === sentence.id;
            return (
              <span
                key={sentence.id}
                data-focus-index={indexById.get(sentence.id)}
                data-focus-active={current ? "true" : undefined}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "[scroll-margin-top:1rem]",
                  current
                    ? "rounded-sm bg-tint text-foreground underline decoration-primary decoration-2 underline-offset-4"
                    : density === "full"
                      ? "text-foreground"
                      : "text-muted-foreground",
                )}
              >
                <BionicText
                  text={sentence.text}
                  enabled={bionic && ready}
                  intensity={settings.intensity}
                />
              </span>
            );
          })
        ) : (
          <BionicText
            text={paragraph.text}
            enabled={bionic && ready}
            intensity={settings.intensity}
          />
        )}
      </p>
      {simplify && lineFocus && active && (
        <ParagraphSimplifyButton
          paragraphIndex={index}
          busy={busy}
          tooLong={paragraph.text.length > 6000}
          onSimplify={() => void onSimplify(paragraph.text, index)}
        />
      )}
    </div>
  );
});
