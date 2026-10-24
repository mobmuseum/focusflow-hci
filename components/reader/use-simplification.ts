"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ReadingDocument } from "@/lib/models";
import { track } from "@/lib/telemetry";
export interface SelectedPassage {
  text: string;
  paragraphIndex: number;
  left: number;
  top: number;
}
export interface Simplification {
  original: string;
  output: string;
  paragraphIndex: number;
  busy: boolean;
  error: string;
}
export function useSimplification(
  document: ReadingDocument,
  root: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const [selected, setSelected] = useState<SelectedPassage | null>(null);
  const [result, setResult] = useState<Simplification | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!enabled) return;
    const capture = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) {
        setSelected(null);
        return;
      }
      const range = selection.getRangeAt(0);
      if (!root.current?.contains(range.commonAncestorContainer)) {
        setSelected(null);
        return;
      }
      const text = selection.toString().trim();
      if (!text || text.length > 6000) {
        setSelected(null);
        return;
      }
      const element =
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement;
      const paragraph = element?.closest<HTMLElement>("[data-paragraph-index]");
      if (!paragraph) {
        setSelected(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      setSelected({
        text,
        paragraphIndex: Number(paragraph?.dataset.paragraphIndex ?? 0),
        left: Math.max(16, Math.min(window.innerWidth - 275, rect.left)),
        top: Math.max(140, Math.min(window.innerHeight - 100, rect.bottom + 8)),
      });
    };
    documentOwner().addEventListener("selectionchange", capture);
    const onResize = () => setSelected(null);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, { passive: true });
    return () => {
      documentOwner().removeEventListener("selectionchange", capture);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize);
    };
  }, [enabled, root]);
  const request = useCallback(
    async (text: string, paragraphIndex: number) => {
      if (!enabled) return;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setSelected(null);
      window.getSelection()?.removeAllRanges();
      setResult({
        original: text,
        output: "",
        paragraphIndex,
        busy: true,
        error: "",
      });
      track("simplify_requested", {
        docId: document.id,
        characters: text.length,
      });
      try {
        const context = document.paragraphs
          .slice(Math.max(0, paragraphIndex - 1), paragraphIndex + 2)
          .map((p) => p.text)
          .join("\n\n")
          .slice(0, 12000);
        const response = await fetch("/api/simplify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docId: document.id,
            selection: text,
            context,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const code =
            response.status === 429
              ? "rate_limit"
              : response.status === 503
                ? "unavailable"
                : "invalid";
          track("simplify_failed", { docId: document.id, code });
          const body = await response.json();
          if (!controller.signal.aborted)
            setResult(
              (value) =>
                value && {
                  ...value,
                  busy: false,
                  error: body.error || "The passage could not be simplified.",
                },
            );
          return;
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error();
        const decoder = new TextDecoder();
        let output = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          output += decoder.decode(value, { stream: true });
          if (output.length > 20000) {
            await reader.cancel();
            throw new Error();
          }
          if (!controller.signal.aborted)
            setResult((previous) => previous && { ...previous, output });
        }
        output += decoder.decode();
        if (!output.trim()) throw new Error();
        if (!controller.signal.aborted) {
          setResult(
            (previous) => previous && { ...previous, output, busy: false },
          );
          track("simplify_completed", {
            docId: document.id,
            cached: response.headers.get("X-Simplify-Cache") === "hit",
          });
        }
      } catch {
        track("simplify_failed", {
          docId: document.id,
          code: controller.signal.aborted ? "cancelled" : "network",
        });
        if (!controller.signal.aborted)
          setResult(
            (previous) =>
              previous && {
                ...previous,
                busy: false,
                error:
                  "The simplification stopped before it finished. You can try again.",
              },
          );
      }
    },
    [document.id, document.paragraphs, enabled],
  );
  function cancel() {
    abort.current?.abort();
    setResult(
      (previous) =>
        previous && {
          ...previous,
          busy: false,
          error: "Simplification stopped. Your original is unchanged.",
        },
    );
  }
  return { selected, result, request, cancel };
}
// Avoid shadowing the ReadingDocument parameter with the browser's Document.
function documentOwner() {
  return window.document;
}
