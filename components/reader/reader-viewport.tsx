"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

type Reveal = () => void;
type Observe = (element: HTMLElement, reveal: Reveal) => () => void;
const ViewportContext = createContext<Observe | null>(null);

/** One observer for the reading, with no text removed from the DOM / accessibility tree. */
export function ReaderViewport({ children }: { children: React.ReactNode }) {
  const observer = useRef<IntersectionObserver | null>(null);
  const waiting = useRef(new Map<HTMLElement, Reveal>());
  const observe = useCallback<Observe>((element, reveal) => {
    waiting.current.set(element, reveal);
    observer.current?.observe(element);
    return () => {
      waiting.current.delete(element);
      observer.current?.unobserve(element);
    };
  }, []);
  useEffect(() => {
    const pending = waiting.current;
    if (!("IntersectionObserver" in window)) {
      pending.forEach((reveal) => reveal());
      return;
    }
    const revealVisible = (element: HTMLElement) => {
      const selection = window.getSelection();
      // Never replace selected text nodes while the reader is copying a passage.
      if (
        selection &&
        !selection.isCollapsed &&
        selection.containsNode(element, true)
      )
        return;
      const reveal = pending.get(element);
      if (!reveal) return;
      pending.delete(element);
      observer.current?.unobserve(element);
      reveal();
    };
    const visible = new Set<HTMLElement>();
    observer.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const element = entry.target as HTMLElement;
          if (entry.isIntersecting) {
            visible.add(element);
            revealVisible(element);
            if (!pending.has(element)) visible.delete(element);
          } else visible.delete(element);
        }
      },
      { rootMargin: "900px 0px" },
    );
    pending.forEach((_, element) => observer.current?.observe(element));
    const selectionChanged = () => {
      if (!window.getSelection()?.isCollapsed) return;
      visible.forEach((element) => {
        revealVisible(element);
        if (!pending.has(element)) visible.delete(element);
      });
    };
    document.addEventListener("selectionchange", selectionChanged);
    return () => {
      observer.current?.disconnect();
      observer.current = null;
      document.removeEventListener("selectionchange", selectionChanged);
    };
  }, []);
  return (
    <ViewportContext.Provider value={observe}>
      {children}
    </ViewportContext.Provider>
  );
}

export function useDeferredFormatting<T extends HTMLElement>(
  initiallyReady: boolean,
) {
  const observe = useContext(ViewportContext);
  const ref = useRef<T>(null);
  const [ready, setReady] = useState(initiallyReady);
  useEffect(() => {
    if (ready || !ref.current) return;
    if (!observe || !("IntersectionObserver" in window)) {
      setReady(true);
      return;
    }
    return observe(ref.current, () => setReady(true));
  }, [observe, ready]);
  return { ref, ready };
}
