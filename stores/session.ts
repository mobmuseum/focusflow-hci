import { create } from "zustand";
interface SessionState {
  documentId: string | null;
  paragraphIndex: number;
  setPosition: (documentId: string, paragraphIndex: number) => void;
}
// Reading position only. Phase 2 timers and Phase 3 adaptive density belong here later.
export const useSessionStore = create<SessionState>((set) => ({
  documentId: null,
  paragraphIndex: 0,
  setPosition: (documentId, paragraphIndex) =>
    set({ documentId, paragraphIndex }),
}));
