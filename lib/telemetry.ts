"use client";
import { createTelemetryId } from "@/lib/telemetry-id";
import { matchesStudyWorkspace, workspaceFromPath } from "@/lib/condition";
import {
  telemetryEventSchema,
  type EventPayload,
  type EventType,
  type TelemetryEvent,
} from "@/lib/telemetry-schema";

const BATCH_SIZE = 20;
const MAX_QUEUE = 200;
let queue: TelemetryEvent[] = [];
let sending = false;
let pending: Promise<boolean> | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let studySessionId: string | null = null;
let studyScope:
  { docId: string | null; taskId: string | null; status: string } | undefined;
let clockOffset = 0;
export function setTelemetryClock(serverNow: number) {
  if (Number.isFinite(serverNow)) clockOffset = serverNow - Date.now();
}
/** Research collection is opt-in and scoped at queue time, never reassigned on flush. */
export function setTelemetrySession(
  sessionId: string | null,
  scope?: typeof studyScope,
) {
  if (studySessionId !== sessionId) queue = [];
  studySessionId = sessionId;
  studyScope = scope;
}

export function track<T extends EventType>(type: T, payload: EventPayload<T>) {
  if (typeof window === "undefined" || !studySessionId) return;
  if (studyScope && type !== "study_activity") {
    const path = window.location?.pathname ?? "";
    if (
      path !== "/study" &&
      !(
        studyScope.status === "active" &&
        matchesStudyWorkspace(studyScope, workspaceFromPath(path))
      )
    )
      return;
  }
  const id = createTelemetryId();
  if (!id) return;
  const parsed = telemetryEventSchema.safeParse({
    id,
    type,
    timestamp: new Date(Date.now() + clockOffset).toISOString(),
    studySessionId,
    payload,
  });
  if (!parsed.success) return; // Never send arbitrary strings or exception messages.
  queue = [...queue.slice(-(MAX_QUEUE - 1)), parsed.data];
  if (queue.length >= BATCH_SIZE) void flushTelemetry();
}

export async function flushTelemetry(pagehide = false): Promise<boolean> {
  if (sending && !pagehide) return pending ?? false;
  const send = async () => {
    while (queue.length) {
      const batch = queue.splice(0, pagehide ? 40 : BATCH_SIZE);
      const body = JSON.stringify({ events: batch });
      if (
        pagehide &&
        navigator.sendBeacon?.(
          "/api/telemetry",
          new Blob([body], { type: "application/json" }),
        )
      )
        continue;
      try {
        const response = await fetch("/api/telemetry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          if (response.status !== 400 && response.status !== 401)
            queue = [
              ...batch.filter(
                (event) => event.studySessionId === studySessionId,
              ),
              ...queue,
            ].slice(0, MAX_QUEUE);
          return false;
        }
      } catch {
        queue = [
          ...batch.filter((event) => event.studySessionId === studySessionId),
          ...queue,
        ].slice(0, MAX_QUEUE);
        return false;
      }
    }
    return true;
  };
  if (pagehide) return send();
  sending = true;
  pending = send();
  try {
    return await pending;
  } finally {
    sending = false;
    pending = null;
  }
}

export function startTelemetry() {
  if (timer) return () => {};
  const onHide = () => {
    void flushTelemetry(true);
  };
  const onVisibility = () => {
    track("tab_visibility_changed", {
      visible: document.visibilityState === "visible",
    });
    if (document.visibilityState === "hidden") onHide();
  };
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", onVisibility);
  timer = setInterval(() => {
    void flushTelemetry();
  }, 5000);
  return () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    window.removeEventListener("pagehide", onHide);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
