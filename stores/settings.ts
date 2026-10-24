import { createStore } from "zustand/vanilla";
import type { ReaderSettings } from "@/lib/settings";
export interface SettingsState {
  settings: ReaderSettings;
  replace: (settings: ReaderSettings) => void;
}
export function createSettingsStore(initial: ReaderSettings) {
  return createStore<SettingsState>()((set) => ({
    settings: initial,
    replace: (settings) => set({ settings }),
  }));
}
