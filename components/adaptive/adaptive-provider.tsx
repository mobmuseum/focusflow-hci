"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { useStudyActivity } from "@/components/adaptive/use-study-activity";
import {
  ADAPTIVE_RULE_VERSION,
  recommendDensity,
  type AdaptivePreferences,
  type CheckinScores,
  type Density,
} from "@/lib/adaptive-engine";
import { conditionPolicy, workspaceHeaders } from "@/lib/condition";
import { track } from "@/lib/telemetry";

function useAdaptiveState(initialPreferences: AdaptivePreferences) {
  const { identity } = useApp();
  const path = usePathname();
  const enabled = conditionPolicy(identity.participant.condition).adaptive;
  const working = path.startsWith("/read/") || /^\/tasks\/.+/.test(path);
  const activity = useStudyActivity(enabled && working);
  const [preferences, setPreferences] = useState(initialPreferences);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [automaticDensity, setAutomaticDensity] = useState<Density>("full");
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [scores, setScores] = useState<{
    value: CheckinScores;
    at: number;
  } | null>(null);
  useEffect(() => {
    if (!enabled) {
      checkinLock.current = false;
      setCheckinOpen(false);
      setScores(null);
      setAutomaticDensity("full");
    }
  }, [enabled]);
  const recentScores =
    scores && Date.now() - scores.at < 1800000 ? scores.value : undefined;
  const recommendation = useMemo(
    () => recommendDensity(activity.signals, recentScores),
    [activity.signals, recentScores],
  );
  const evaluated = useRef("");
  const lastApplied = useRef(0);
  const density =
    enabled && working
      ? preferences.mode === "automatic"
        ? automaticDensity
        : preferences.density
      : "full";
  useEffect(() => {
    if (!enabled || !working || activity.onBreak) return;
    const signature = JSON.stringify({
      recommendation,
      scores: recentScores,
      mode: preferences.mode,
    });
    const immediate = !!scores && scores.at > lastApplied.current;
    const changed = recommendation.density !== automaticDensity;
    const allowed =
      !changed || immediate || Date.now() - lastApplied.current >= 120000;
    if (!allowed || evaluated.current === signature) return;
    evaluated.current = signature;
    const applied = preferences.mode === "automatic";
    track("adaptive_evaluated", {
      version: ADAPTIVE_RULE_VERSION,
      signals: activity.signals,
      ...(recentScores ? { scores: recentScores } : {}),
      ...recommendation,
      applied,
    });
    if (applied && changed) {
      setAutomaticDensity(recommendation.density);
      lastApplied.current = Date.now();
      track("density_changed", {
        density: recommendation.density,
        source: "automatic",
      });
    }
  }, [
    enabled,
    working,
    recommendation,
    recentScores,
    preferences.mode,
    automaticDensity,
    activity.signals,
    activity.onBreak,
    scores,
  ]);
  const checkinLock = useRef(false);
  function openCheckin(source: "manual" | "scheduled" = "manual") {
    if (!enabled || checkinLock.current) return;
    checkinLock.current = true;
    setCheckinOpen(true);
    track("checkin_shown", { source });
  }
  useEffect(() => {
    if (
      enabled &&
      working &&
      preferences.checkins &&
      !activity.onBreak &&
      activity.checkinMs >= preferences.checkinMinutes * 60000 &&
      !checkinLock.current
    ) {
      checkinLock.current = true;
      setCheckinOpen(true);
      track("checkin_shown", { source: "scheduled" });
    }
  }, [
    activity.checkinMs,
    activity.onBreak,
    preferences.checkins,
    preferences.checkinMinutes,
    enabled,
    working,
  ]);
  function closeCheckin() {
    checkinLock.current = false;
    setCheckinOpen(false);
    activity.resetCheckin();
  }
  async function submitCheckin(value: CheckinScores) {
    if (!enabled || pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/checkins", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...workspaceHeaders() },
        body: JSON.stringify(value),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as { id: string };
      setScores({ value, at: Date.now() });
      closeCheckin();
      track("checkin_completed", { checkinId: result.id, scores: value });
      return true;
    } catch {
      setError("Your check-in could not be saved. Try again or skip it.");
      track("adaptive_action_failed", {
        action: "checkin",
        code: "unavailable",
      });
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function savePreferences(value: AdaptivePreferences) {
    if (!enabled || pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/adaptive", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...workspaceHeaders() },
        body: JSON.stringify(value),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as {
        preferences: AdaptivePreferences;
      };
      setPreferences(result.preferences);
      track("adaptive_preferences_changed", result.preferences);
      if (value.mode === "automatic") {
        setAutomaticDensity(recommendation.density);
        lastApplied.current = Date.now();
      }
      return true;
    } catch {
      setError("These preferences could not be saved. Try again.");
      track("adaptive_action_failed", {
        action: "preferences",
        code: "unavailable",
      });
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function selectDensity(
    value: Density,
    source: "manual" | "recommendation" | "escape" = "manual",
  ) {
    if (!enabled) return;
    const next: AdaptivePreferences = {
      ...preferences,
      mode: "manual",
      density: value,
    };
    // A student's override must work even when saving to the server fails.
    setPreferences(next);
    track("density_changed", { density: value, source });
    if (source === "escape")
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(`[data-density-option="${value}"]`)
          ?.focus({ preventScroll: true }),
      );
    if (!(await savePreferences(next)))
      setError(
        "Your layout changed for this session but could not be saved. Save it in Preferences when your connection returns.",
      );
  }
  return {
    enabled,
    working,
    preferences,
    savePreferences,
    busy,
    error,
    density,
    recommendation,
    hasRecentCheckin: !!recentScores,
    activity,
    checkinOpen,
    openCheckin,
    submitCheckin,
    selectDensity,
    skipCheckin: () => {
      track("checkin_skipped", {});
      closeCheckin();
    },
  };
}
const Context = createContext<ReturnType<typeof useAdaptiveState> | null>(null);
const DensityContext = createContext<Density>("full");
const BreakContext = createContext(false);
export function AdaptiveProvider({
  initialPreferences,
  children,
}: {
  initialPreferences: AdaptivePreferences;
  children: React.ReactNode;
}) {
  const value = useAdaptiveState(initialPreferences);
  return (
    <Context.Provider value={value}>
      <DensityContext.Provider value={value.density}>
        <BreakContext.Provider value={value.activity.onBreak}>
          {children}
        </BreakContext.Provider>
      </DensityContext.Provider>
    </Context.Provider>
  );
}
export function useAdaptive() {
  const context = useContext(Context);
  if (!context) throw new Error("AdaptiveProvider is required");
  return context;
}
export function useDensity() {
  return useContext(DensityContext);
}
export function useOnBreak() {
  return useContext(BreakContext);
}
