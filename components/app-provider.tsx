"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { createSettingsStore } from "@/stores/settings";
import type { Identity } from "@/lib/models";
import { defaultSettings, type ReaderSettings } from "@/lib/settings";
import { conditionPolicy } from "@/lib/condition";
import { track, startTelemetry } from "@/lib/telemetry";

const Context = createContext<{
  identity: Identity;
  ready: boolean;
  store: ReturnType<typeof createSettingsStore>;
  saveError: string;
  retry: () => void;
  update: <K extends keyof ReaderSettings>(
    key: K,
    value: ReaderSettings[K],
  ) => void;
  reset: () => void;
} | null>(null);
export function AppProvider({
  identity,
  initialSettings,
  children,
}: {
  identity: Identity;
  initialSettings: ReaderSettings;
  children: React.ReactNode;
}) {
  const [store] = useState(() => createSettingsStore(initialSettings));
  const settings = useStore(store, (s) => s.settings);
  const [saveError, setSaveError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [retryVersion, setRetryVersion] = useState(0);
  const chain = useRef(Promise.resolve());
  const policy = conditionPolicy(identity.participant.condition);
  useEffect(() => startTelemetry(), []);
  useEffect(() => {
    document.documentElement.dataset.theme = policy.typography
      ? settings.theme
      : "light";
  }, [settings.theme, policy.typography]);
  useEffect(() => {
    const snapshot = JSON.stringify(settings);
    if (!policy.typography) return;
    const timeout = setTimeout(() => {
      chain.current = chain.current.then(async () => {
        try {
          const response = await fetch("/api/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: snapshot,
          });
          if (!response.ok) throw new Error();
          setSaveError("");
        } catch {
          setSaveError(
            "Your preferences haven’t saved. Check your connection and try again.",
          );
        }
      });
    }, 300);
    return () => clearTimeout(timeout);
  }, [settings, policy.typography, retryVersion]);
  function update<K extends keyof ReaderSettings>(
    key: K,
    value: ReaderSettings[K],
  ) {
    if (!policy.typography) return;
    store.getState().replace({ ...store.getState().settings, [key]: value });
    track("settings_changed", { key, value });
  }
  function reset() {
    if (!policy.typography) return;
    store.getState().replace({ ...defaultSettings });
    track("settings_changed", { key: "reset", value: "default" });
  }
  return (
    <Context.Provider
      value={{
        identity,
        ready,
        store,
        update,
        reset,
        saveError,
        retry: () => setRetryVersion((v) => v + 1),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useApp() {
  const context = useContext(Context);
  if (!context) throw new Error("AppProvider is required");
  return context;
}
export function useReaderSettings() {
  return useStore(useApp().store, (s) => s.settings);
}
