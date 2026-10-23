"use client";
import { useId, useMemo } from "react";
import type { ReadingDocument } from "@/lib/models";
import { cn } from "@/lib/utils";
import { conditionPolicy } from "@/lib/condition";
import { readerStyle } from "@/lib/reader-style";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { BionicText } from "@/components/reader/bionic-text";
import { useLineFocus } from "@/components/reader/use-line-focus";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
export function ReadingContent({ document, initialParagraphIndex }: { document: ReadingDocument; initialParagraphIndex: number }) {
  const { identity } = useApp(); const settings = useReaderSettings();
  const policy = conditionPolicy(identity.participant.condition);
  const enabled = policy.lineFocus && settings.lineFocus;
  const focus = useLineFocus(document, settings.granularity, enabled, initialParagraphIndex);
  const indexById = useMemo(() => new Map(focus.units.map((unit, index) => [unit.id, index])), [focus.units]);
  const hintId = useId(); const activeId = focus.units[focus.activeIndex]?.id;
  return <>{enabled && <div className="mb-6 rounded-md border bg-muted px-3 py-2"><div className="flex items-center justify-between gap-2"><Button variant="ghost" className="px-2" disabled={focus.activeIndex === 0} aria-label="Focus previous unit" onClick={() => focus.move(focus.activeIndex - 1, "keyboard", true)}><Icon name="back" /></Button><p className="text-center text-sm" role="status" aria-live="polite" aria-atomic="true">{settings.granularity === "paragraph" ? "Paragraph" : "Sentence"} {focus.activeIndex + 1} of {focus.units.length}</p><Button variant="ghost" className="px-2" disabled={focus.activeIndex >= focus.units.length - 1} aria-label="Focus next unit" onClick={() => focus.move(focus.activeIndex + 1, "keyboard", true)}><Icon name="arrow" /></Button></div><p id={hintId} className="pb-1 text-center text-xs text-muted-foreground">Click text, use arrow keys in the reading area, or scroll.</p></div>}<div ref={focus.container} role="region" aria-label="Reading text" aria-describedby={enabled ? hintId : undefined} tabIndex={enabled ? 0 : undefined} className="reader-copy mx-auto max-w-[64ch] rounded-md" style={readerStyle(settings, identity.participant.condition)}>{document.paragraphs.map((paragraph, paragraphIndex) => {
    const index = settings.granularity === "paragraph" ? paragraphIndex : undefined;
    const current = enabled && paragraph.id === activeId;
    return <p key={paragraph.id} data-focus-index={enabled ? index : undefined} data-focus-active={current ? "true" : undefined} aria-current={current ? "true" : undefined} className={cn("mb-6 whitespace-pre-line border-l-[3px] border-transparent px-3 py-3 [scroll-margin-top:12rem] sm:px-4", enabled && settings.granularity === "paragraph" && (current ? "rounded-r-md border-primary bg-tint text-foreground" : "text-muted-foreground"))}>{settings.granularity === "sentence" && enabled ? paragraph.sentences.map(sentence => {
      const active = activeId === sentence.id;
      return <span key={sentence.id} data-focus-index={indexById.get(sentence.id)} data-focus-active={active ? "true" : undefined} aria-current={active ? "true" : undefined} className={cn("[scroll-margin-top:12rem]", active ? "rounded-sm bg-tint text-foreground underline decoration-primary decoration-2 underline-offset-4" : "text-muted-foreground")}><BionicText text={sentence.text} enabled={policy.bionic && settings.bionic} intensity={settings.intensity} /></span>;
    }) : <BionicText text={paragraph.text} enabled={policy.bionic && settings.bionic} intensity={settings.intensity} />}</p>;
  })}</div>{focus.positionError && <p role="status" className="mt-4 text-xs text-muted-foreground">Your reading position could not be saved. Your document is still available.</p>}</>;
}
