import { create } from "zustand";
interface SessionState {
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  documentId: string | null;
  paragraphIndex: number;
  setPosition: (documentId: string, paragraphIndex: number) => void;
}
// Session UI only. Timers are persisted on the server; adaptive density is Phase 3.
export const useSessionStore = create<SessionState>((set) => ({
  focusMode: false,
  setFocusMode: (focusMode) => set({ focusMode }),
  documentId: null,
  paragraphIndex: 0,
  setPosition: (documentId, paragraphIndex) =>
    set({ documentId, paragraphIndex }),
}));
