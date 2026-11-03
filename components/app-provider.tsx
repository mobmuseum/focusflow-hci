"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { usePathname } from "next/navigation";
import { createSettingsStore } from "@/stores/settings";
import type { Identity } from "@/lib/models";
import { defaultSettings, type ReaderSettings } from "@/lib/settings";
import {
  conditionPolicy,
  workspaceCondition,
  workspaceFromPath,
  workspaceHeaders,
} from "@/lib/condition";
import type { StudyStatus } from "@/lib/study";
import { track, startTelemetry } from "@/lib/telemetry";

const Context = createContext<{
  identity: Identity;
  studyStatus: StudyStatus;
  adoptStudyStatus: (value: StudyStatus) => boolean;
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
  initialStudyStatus,
  children,
}: {
  identity: Identity;
  initialSettings: ReaderSettings;
  initialStudyStatus: StudyStatus;
  children: React.ReactNode;
}) {
  const [store] = useState(() => createSettingsStore(initialSettings));
  const [studyStatus, setStudyStatus] = useState(initialStudyStatus);
  const latestStatus = useRef(initialStudyStatus);
  const adoptStudyStatus = useCallback((value: StudyStatus) => {
    // A late poll or prefetched route must not restore an already finished work interval.
    if (
      value.participantId !== latestStatus.current.participantId ||
      value.serverNow < latestStatus.current.serverNow
    )
      return false;
    latestStatus.current = value;
    setStudyStatus(value);
    return true;
  }, []);
  useEffect(() => {
    adoptStudyStatus(initialStudyStatus);
  }, [initialStudyStatus, adoptStudyStatus]);
  const path = usePathname();
  const condition = workspaceCondition(
    studyStatus,
    workspaceFromPath(path),
    studyStatus.enrollment ? "focusflow" : identity.participant.condition,
  );
  const effectiveIdentity = {
    ...identity,
    participant: { ...identity.participant, condition },
  };
  const settings = useStore(store, (s) => s.settings);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initialSettings),
  );
  const [saveError, setSaveError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [retryVersion, setRetryVersion] = useState(0);
  const chain = useRef(Promise.resolve());
  const policy = conditionPolicy(condition);
  useEffect(() => {
    track("workspace_condition_changed", {
      condition,
      source:
        studyStatus.session?.status === "active" &&
        condition === studyStatus.session.condition &&
        workspaceFromPath(path).kind !== "personal"
          ? "study"
          : "personal",
    });
  }, [
    condition,
    path,
    studyStatus.session?.status,
    studyStatus.session?.condition,
  ]);
  useEffect(() => startTelemetry(), []);
  useEffect(() => {
    document.documentElement.dataset.theme = policy.typography
      ? settings.theme
      : "light";
  }, [settings.theme, policy.typography]);
  useEffect(() => {
    const snapshot = JSON.stringify(settings);
    if (snapshot === savedSnapshot) {
      setSaveError("");
      return;
    }
    const headers = {
      "Content-Type": "application/json",
      ...workspaceHeaders(),
    };
    if (!policy.typography) return;
    let cancelled = false;
    const timeout = setTimeout(() => {
      chain.current = chain.current.then(async () => {
        if (cancelled) return;
        try {
          const response = await fetch("/api/settings", {
            method: "PATCH",
            headers,
            body: snapshot,
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error();
          setSavedSnapshot(snapshot);
          if (snapshot === JSON.stringify(store.getState().settings))
            setSaveError("");
        } catch {
          if (snapshot === JSON.stringify(store.getState().settings))
            setSaveError(
              "Your preferences haven’t saved. Check your connection and try again.",
            );
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [settings, savedSnapshot, policy.typography, retryVersion, store]);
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
        identity: effectiveIdentity,
        studyStatus,
        adoptStudyStatus,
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
