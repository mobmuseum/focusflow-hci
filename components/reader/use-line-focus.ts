"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReadingDocument } from "@/lib/models";
import { clampFocus, focusUnits } from "@/lib/focus";
import { track } from "@/lib/telemetry";
import { useSessionStore } from "@/stores/session";
import { observeReadingPosition } from "@/components/reader/observe-reading-position";
export function useLineFocus(
  document: ReadingDocument,
  granularity: "sentence" | "paragraph",
  enabled: boolean,
  initialParagraphIndex: number,
) {
  const container = useRef<HTMLDivElement>(null);
  const units = useMemo(
    () => focusUnits(document.paragraphs, granularity),
    [document.paragraphs, granularity],
  );
  const [position, setPosition] = useState({
    paragraphIndex: clampFocus(
      initialParagraphIndex,
      document.paragraphs.length,
    ),
    sentenceIndex: 0,
  });
  const [positionError, setPositionError] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const activeIndex = Math.max(
    0,
    units.findIndex(
      (u) =>
        u.paragraphIndex === position.paragraphIndex &&
        (granularity === "paragraph" ||
          u.sentenceIndex === position.sentenceIndex),
    ),
  );
  const activeRef = useRef(activeIndex);
  activeRef.current = activeIndex;
  const ignoreObserverUntil = useRef(0);
  const followScroll = useRef(true);
  useEffect(() => {
    if (!enabled) return;
    const intent = () => {
      followScroll.current = true;
      ignoreObserverUntil.current = 0;
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("input, select, textarea, [contenteditable=true]")
      )
        return;
      if (
        ["PageDown", "PageUp", "Home", "End", " "].includes(event.key) ||
        (event.target !== container.current &&
          ["ArrowDown", "ArrowUp"].includes(event.key))
      )
        intent();
    };
    window.addEventListener("wheel", intent, { passive: true });
    window.addEventListener("touchmove", intent, { passive: true });
    window.addEventListener("pointerdown", intent, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("wheel", intent);
      window.removeEventListener("touchmove", intent);
      window.removeEventListener("pointerdown", intent);
      window.removeEventListener("keydown", key);
    };
  }, [enabled]);
  const previousGranularity = useRef(granularity);
  useLayoutEffect(() => {
    if (previousGranularity.current !== granularity && enabled) {
      followScroll.current = false;
      ignoreObserverUntil.current = Date.now() + 700;
      container.current
        ?.querySelector<HTMLElement>(
          `[data-focus-index="${activeRef.current}"]`,
        )
        ?.scrollIntoView({ block: "center", behavior: "instant" });
    }
    previousGranularity.current = granularity;
  }, [enabled, granularity]);
  useEffect(() => {
    if (enabled)
      useSessionStore
        .getState()
        .setPosition(
          document.id,
          position.paragraphIndex,
          position.sentenceIndex,
          granularity,
        );
  }, [document.id, enabled, position, granularity]);
  const restored = useRef(false);
  useEffect(() => {
    if (!enabled || restored.current || !container.current) return;
    restored.current = true;
    if (initialParagraphIndex > 0) {
      followScroll.current = false;
      ignoreObserverUntil.current = Date.now() + 700;
      container.current
        .querySelector<HTMLElement>(`[data-focus-index="${activeRef.current}"]`)
        ?.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, [enabled, initialParagraphIndex]);
  const move = useCallback(
    (
      index: number,
      source: "click" | "keyboard" | "scroll",
      scroll = false,
    ) => {
      const next = clampFocus(index, units.length);
      const unit = units[next];
      if (!enabled || !unit || (next === activeRef.current && !scroll)) return;
      if (source !== "scroll") {
        followScroll.current = false;
        ignoreObserverUntil.current = Date.now() + 700;
      }
      activeRef.current = next;
      setPosition({
        paragraphIndex: unit.paragraphIndex,
        sentenceIndex: unit.sentenceIndex,
      });
      if (source !== "scroll")
        setAnnouncement(
          `${granularity === "paragraph" ? "Paragraph" : "Sentence"} ${next + 1} of ${units.length}`,
        );
      useSessionStore
        .getState()
        .setPosition(
          document.id,
          unit.paragraphIndex,
          unit.sentenceIndex ?? 0,
          granularity,
        );
      track("reader_position_changed", {
        docId: document.id,
        index: next,
        granularity,
        source,
      });
      if (scroll)
        container.current
          ?.querySelector<HTMLElement>(`[data-focus-index="${next}"]`)
          ?.scrollIntoView({ block: "center", behavior: "instant" });
    },
    [document.id, enabled, granularity, units],
  );
  useEffect(() => {
    const root = container.current;
    if (!enabled || !root) return;
    // A focusable document region retains native text semantics and one keyboard stop.
    const click = (event: MouseEvent) => {
      if (window.getSelection()?.isCollapsed === false) return;
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-focus-index]")
          : null;
      if (target) move(Number(target.dataset.focusIndex), "click");
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.target !== root
      )
        return;
      const increment = ["ArrowDown", "ArrowRight"].includes(event.key)
        ? 1
        : ["ArrowUp", "ArrowLeft"].includes(event.key)
          ? -1
          : 0;
      if (increment) {
        event.preventDefault();
        move(activeRef.current + increment, "keyboard", true);
      }
    };
    root.addEventListener("click", click);
    root.addEventListener("keydown", keydown);
    return () => {
      root.removeEventListener("click", click);
      root.removeEventListener("keydown", keydown);
    };
  }, [enabled, move]);
  useEffect(() => {
    if (!enabled || !container.current || !("IntersectionObserver" in window))
      return;
    return observeReadingPosition(container.current, granularity, (index) => {
      if (followScroll.current && Date.now() >= ignoreObserverUntil.current)
        move(index, "scroll");
    });
  }, [enabled, granularity, move]);
  useEffect(() => {
    if (!enabled) return;
    const timeout = setTimeout(() => {
      void fetch(`/api/documents/${document.id}/position`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paragraphIndex: position.paragraphIndex }),
      })
        .then((response) => setPositionError(!response.ok))
        .catch(() => setPositionError(true));
    }, 700);
    return () => clearTimeout(timeout);
  }, [document.id, enabled, position.paragraphIndex]);
  return { container, units, activeIndex, move, positionError, announcement };
}
