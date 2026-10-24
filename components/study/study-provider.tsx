"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { useOnBreak } from "@/components/adaptive/adaptive-provider";
import {
  setTelemetrySession,
  setTelemetryClock,
  track,
  flushTelemetry,
} from "@/lib/telemetry";
import { createTelemetryId } from "@/lib/telemetry-id";
import type { StudyStatus } from "@/lib/study";

const Context = createContext<{
  status: StudyStatus;
  refresh: () => Promise<void>;
  adopt: (value: StudyStatus) => void;
  stopObservation: () => void;
  restartObservation: () => void;
} | null>(null);
export function StudyProvider({
  initialStatus,
  children,
}: {
  initialStatus: StudyStatus;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState(initialStatus);
  const { identity } = useApp();
  const path = usePathname();
  const onBreak = useOnBreak();
  const session = status.session;
  const sessionId = session?.id;
  const sessionStatus = session?.status;
  const docId = session?.docId;
  const taskId = session?.taskId;
  const tabId = useRef<string | null>(null);
  const stop = useRef(() => {});
  const [observationVersion, setObservationVersion] = useState(0);
  function adopt(value: StudyStatus) {
    setTelemetryClock(value.serverNow);
    setTelemetrySession(
      value.enrollment &&
        !value.enrollment.withdrawnAt &&
        value.enrollment.expiresAt > Date.now()
        ? (value.session?.id ?? null)
        : null,
    );
    setStatus(value);
    if (
      value.enrollment?.assignedCondition &&
      value.enrollment.assignedCondition !== identity.participant.condition
    )
      window.location.reload();
  }
  async function refresh() {
    try {
      const response = await fetch("/api/study", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return;
      adopt((await response.json()) as StudyStatus);
    } catch {
      // Offline polling must not interrupt personal reading or discard form
      // drafts. Explicit study mutations still report their own save failures.
    }
  }
  useEffect(() => {
    setTelemetryClock(initialStatus.serverNow);
    setTelemetrySession(
      initialStatus.enrollment &&
        !initialStatus.enrollment.withdrawnAt &&
        initialStatus.enrollment.expiresAt > Date.now()
        ? (initialStatus.session?.id ?? null)
        : null,
    );
    return () => setTelemetrySession(null);
  }, [initialStatus]);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(check, 10000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
    // The status endpoint revalidates assignment and consent; no participant-controlled role is trusted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.participant.condition]);
  useEffect(() => {
    if (!sessionId || sessionStatus !== "active") return;
    tabId.current ??= createTelemetryId();
    if (!tabId.current) return;
    const id = tabId.current;
    let lastInput = Date.now();
    let focused = document.hasFocus();
    let stopped = false;
    const scope = path === `/read/${docId}` || path === `/tasks/${taskId}`;
    const emit = (finish = false) => {
      const reason = finish
        ? "finish"
        : document.visibilityState !== "visible"
          ? "hidden"
          : !focused
            ? "blur"
            : onBreak
              ? "break"
              : !scope
                ? "outside"
                : Date.now() - lastInput >= 120000
                  ? "idle"
                  : "active";
      track("study_activity", {
        tabId: id,
        active: reason === "active",
        reason,
      });
    };
    const input = () => {
      lastInput = Date.now();
    };
    const blur = () => {
      focused = false;
      emit();
      void flushTelemetry();
    };
    const focus = () => {
      focused = true;
      lastInput = Date.now();
      emit();
    };
    const visibility = () => {
      if (document.visibilityState === "visible") focus();
      else blur();
    };
    stop.current = () => {
      if (!stopped) {
        emit(true);
        stopped = true;
      }
    };
    const interval = setInterval(() => {
      if (!stopped) emit();
    }, 5000);
    emit();
    document.addEventListener("pointerdown", input, { passive: true });
    document.addEventListener("keydown", input);
    window.addEventListener("scroll", input, { passive: true });
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", blur);
    return () => {
      stop.current();
      clearInterval(interval);
      document.removeEventListener("pointerdown", input);
      document.removeEventListener("keydown", input);
      window.removeEventListener("scroll", input);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", blur);
    };
  }, [
    sessionId,
    sessionStatus,
    docId,
    taskId,
    path,
    onBreak,
    observationVersion,
  ]);
  return (
    <Context.Provider
      value={{
        status,
        refresh,
        adopt,
        stopObservation: () => stop.current(),
        restartObservation: () => setObservationVersion((value) => value + 1),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useStudy() {
  const context = useContext(Context);
  if (!context) throw new Error("StudyProvider is required");
  return context;
}
