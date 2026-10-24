import { create } from "zustand";
import type { ReadingAnchor } from "@/lib/recovery";
interface SessionState {
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  documentId: string | null;
  paragraphIndex: number;
  sentenceIndex: number;
  granularity: "sentence" | "paragraph";
  recoveryAvailable: boolean;
  setPosition: (
    documentId: string,
    paragraphIndex: number,
    sentenceIndex?: number,
    granularity?: "sentence" | "paragraph",
  ) => void;
  resumeRequest: (ReadingAnchor & { requestId: number }) | null;
  requestResume: (anchor: ReadingAnchor) => void;
}
// Session UI only. Preferences, check-ins and timers are persisted on the server.
export const useSessionStore = create<SessionState>((set) => ({
  focusMode: false,
  setFocusMode: (focusMode) => set({ focusMode }),
  documentId: null,
  paragraphIndex: 0,
  sentenceIndex: 0,
  granularity: "paragraph",
  recoveryAvailable: false,
  setPosition: (
    documentId,
    paragraphIndex,
    sentenceIndex = 0,
    granularity = "paragraph",
  ) => set({ documentId, paragraphIndex, sentenceIndex, granularity }),
  resumeRequest: null,
  requestResume: (anchor) =>
    set({ resumeRequest: { ...anchor, requestId: Date.now() } }),
}));
