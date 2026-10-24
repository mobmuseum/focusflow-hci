"use client";
import { useEffect, useRef, type RefObject } from "react";
import type { ReadingDocument } from "@/lib/models";
import { useSessionStore } from "@/stores/session";
import { track } from "@/lib/telemetry";
import { focusUnits } from "@/lib/focus";

export function useReaderRecovery(
  document: ReadingDocument,
  container: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  lineFocus: boolean,
  granularity: "sentence" | "paragraph",
  initialParagraphIndex: number,
  move: (index: number, source: "keyboard", scroll: boolean) => void,
) {
  const resume = useSessionStore((state) => state.resumeRequest);
  const ignoreObserverUntil = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    useSessionStore
      .getState()
      .setPosition(
        document.id,
        initialParagraphIndex,
        0,
        lineFocus ? granularity : "paragraph",
      );
    return () => {
      if (useSessionStore.getState().documentId === document.id)
        useSessionStore.setState({ documentId: null });
    };
    // Initial anchor only; changing aids must preserve the current position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id, initialParagraphIndex, enabled]);
  useEffect(() => {
    if (!enabled || lineFocus || !container.current) return;
    const root = container.current;
    const visible = new Map<Element, IntersectionObserverEntry>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.set(entry.target, entry);
          else visible.delete(entry.target);
        }
        const nearest = [...visible.values()].sort(
          (a, b) =>
            Math.abs(a.boundingClientRect.top - 180) -
            Math.abs(b.boundingClientRect.top - 180),
        )[0];
        if (Date.now() < ignoreObserverUntil.current) return;
        const index = nearest
          ? Number((nearest.target as HTMLElement).dataset.paragraphIndex)
          : -1;
        if (
          index >= 0 &&
          (useSessionStore.getState().paragraphIndex !== index ||
            useSessionStore.getState().granularity !== "paragraph")
        ) {
          useSessionStore.getState().setPosition(document.id, index);
          track("reader_position_changed", {
            docId: document.id,
            index,
            granularity: "paragraph",
            source: "scroll",
          });
        }
      },
      { rootMargin: "-160px 0px -45% 0px", threshold: [0, 0.5, 1] },
    );
    root
      .querySelectorAll("[data-paragraph-index]")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [document.id, enabled, lineFocus, container]);
  useEffect(() => {
    if (
      !enabled ||
      !resume ||
      resume.docId !== document.id ||
      !container.current
    )
      return;
    const paragraph = document.paragraphs[resume.paragraphIndex];
    if (!paragraph) return;
    ignoreObserverUntil.current = Date.now() + 700;
    useSessionStore
      .getState()
      .setPosition(
        document.id,
        resume.paragraphIndex,
        resume.sentenceIndex,
        resume.granularity,
      );
    if (lineFocus) {
      const units = focusUnits(document.paragraphs, granularity);
      const index = units.findIndex(
        (unit) =>
          unit.paragraphIndex === resume.paragraphIndex &&
          (granularity === "paragraph" ||
            unit.sentenceIndex === resume.sentenceIndex),
      );
      move(Math.max(0, index), "keyboard", true);
    } else
      container.current
        .querySelector<HTMLElement>(
          `[data-paragraph-index="${resume.paragraphIndex}"]`,
        )
        ?.scrollIntoView({ block: "center", behavior: "instant" });
    container.current.focus({ preventScroll: true });
    useSessionStore.setState({ resumeRequest: null });
  }, [resume, document, container, enabled, lineFocus, granularity, move]);
}
