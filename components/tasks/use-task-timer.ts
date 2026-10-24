"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { remainingAt, type TaskTimer, type TimerAction } from "@/lib/timer";
import {
  taskRequest,
  taskErrorCode,
  taskErrorMessage,
} from "@/lib/task-client";
import { track } from "@/lib/telemetry";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
interface TimerResponse {
  timer: TaskTimer | null;
  serverNow: number;
}
export function useTaskTimer(
  taskId: string,
  enabled: boolean,
  refreshKey: number,
) {
  const { onBreak } = useAdaptive().activity;
  const [timer, setTimer] = useState<TaskTimer | null>(null);
  const snapshot = useRef<TaskTimer | null>(null);
  const offset = useRef(0);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const adopt = useCallback((response: TimerResponse) => {
    snapshot.current = response.timer;
    offset.current = response.serverNow - Date.now();
    setTimer(response.timer);
    setNow(response.serverNow);
    setReady(true);
  }, []);
  const reload = useCallback(async () => {
    if (!enabled || pending.current) return;
    const token = ++sequence.current;
    try {
      const response = await taskRequest<TimerResponse>(
        `/api/tasks/${taskId}/timer`,
      );
      if (token === sequence.current) {
        adopt(response);
        setError("");
      }
    } catch {
      if (token === sequence.current)
        setError(
          "The timer could not be loaded. Check your connection and retry.",
        );
    }
  }, [enabled, taskId, adopt]);
  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => setNow(Date.now() + offset.current);
    const interval = setInterval(tick, 1000);
    const visible = () => {
      if (document.visibilityState === "visible") {
        tick();
        void reload();
      }
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    window.addEventListener("focusflow:timer-updated", visible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      window.removeEventListener("focusflow:timer-updated", visible);
    };
  }, [enabled, reload]);
  const command = useCallback(
    async (action: TimerAction["action"], stepId?: string) => {
      if (!enabled || pending.current) return false;
      if (onBreak && (action === "start" || action === "resume")) return false;
      pending.current = true;
      setBusy(true);
      setError("");
      ++sequence.current;
      const version = snapshot.current?.version ?? null;
      try {
        const body =
          action === "start"
            ? { action, stepId, version }
            : { action, version };
        const response = await taskRequest<TimerResponse>(
          `/api/tasks/${taskId}/timer`,
          "PATCH",
          body,
        );
        adopt(response);
        if (response.timer)
          track("timer_changed", {
            taskId,
            stepId: response.timer.stepId,
            action,
            durationMs: response.timer.durationMs,
            remainingMs: remainingAt(response.timer, response.serverNow),
          });
        return true;
      } catch (cause) {
        setError(taskErrorMessage(cause));
        track("task_action_failed", {
          action: "timer",
          code: taskErrorCode(cause),
        });
        return false;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [enabled, taskId, adopt, onBreak],
  );
  const remaining = timer ? remainingAt(timer, now) : 0;
  const finishing = useRef<string | null>(null);
  useEffect(() => {
    if (
      !enabled ||
      !ready ||
      !timer ||
      timer.taskId !== taskId ||
      timer.state !== "running" ||
      remaining > 0 ||
      busy
    )
      return;
    const key = `${timer.taskId}:${timer.version}`;
    if (finishing.current === key) return;
    finishing.current = key;
    void command("finish");
  }, [timer, remaining, enabled, ready, taskId, busy, command]);
  return { timer, remaining, ready, busy, error, command, reload, onBreak };
}
