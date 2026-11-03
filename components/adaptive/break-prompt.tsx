"use client";
import { workspaceHeaders } from "@/lib/condition";
import { useEffect, useRef, useState } from "react";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/telemetry";
import type { TaskTimer } from "@/lib/timer";

export function BreakPrompt() {
  const adaptive = useAdaptive();
  const { activity, preferences } = adaptive;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const shown = useRef(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  const visible =
    adaptive.enabled && adaptive.working && (open || activity.onBreak);
  useEffect(() => {
    if (!visible || !panel.current) return;
    const element = panel.current;
    const updateHeight = () =>
      document.documentElement.style.setProperty(
        "--break-height",
        `${Math.ceil(element.getBoundingClientRect().height)}px`,
      );
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--break-height");
    };
  }, [visible]);
  useEffect(() => {
    if (
      !adaptive.enabled ||
      !adaptive.working ||
      !preferences.breaks ||
      activity.onBreak ||
      adaptive.checkinOpen ||
      shown.current
    )
      return;
    if (activity.focusMs >= preferences.breakMinutes * 60000) {
      shown.current = true;
      setOpen(true);
      track("break_prompt_shown", {
        activeMinutes: Math.min(1440, Math.floor(activity.focusMs / 60000)),
      });
    }
  }, [
    adaptive.enabled,
    adaptive.working,
    preferences.breaks,
    preferences.breakMinutes,
    activity.focusMs,
    activity.onBreak,
    adaptive.checkinOpen,
  ]);
  useEffect(() => {
    const show = () => {
      if (!adaptive.enabled || !adaptive.working || activity.onBreak) return;
      shown.current = true;
      setOpen(true);
      track("break_prompt_shown", {
        activeMinutes: Math.min(1440, Math.floor(activity.focusMs / 60000)),
      });
    };
    window.addEventListener("focusflow:offer-break", show);
    return () => window.removeEventListener("focusflow:offer-break", show);
  }, [adaptive.enabled, adaptive.working, activity.onBreak, activity.focusMs]);
  function dismiss(snooze: boolean) {
    activity.resetBreak(snooze ? 5 : 0, preferences.breakMinutes);
    setOpen(false);
    setError("");
    shown.current = false;
    track("break_action", {
      action: snooze ? "snooze" : "dismiss",
      durationSeconds: snooze ? 300 : 0,
    });
    document
      .querySelector<HTMLButtonElement>("[data-offer-break]")
      ?.focus({ preventScroll: true });
  }
  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/breaks", {
        method: "POST",
        headers: workspaceHeaders(),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as {
        pausedTimer: TaskTimer | null;
      };
      if (result.pausedTimer) {
        const timer = result.pausedTimer;
        track("timer_changed", {
          taskId: timer.taskId,
          stepId: timer.stepId,
          action: timer.state === "finished" ? "finish" : "pause",
          durationMs: timer.durationMs,
          remainingMs: timer.remainingMs,
        });
        window.dispatchEvent(new Event("focusflow:timer-updated"));
      }
      activity.startBreak();
      activity.resetCheckin();
      setOpen(false);
      track("break_action", { action: "start", durationSeconds: 120 });
    } catch {
      setError(
        "The break could not start because the timer state could not be saved. Try again.",
      );
      track("break_failed", { code: "unavailable" });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (!visible) return null;
  return (
    <aside
      ref={panel}
      className="sticky top-[var(--header-height,76px)] z-30 border-y bg-card px-4 py-3 shadow-calm"
      aria-labelledby="break-heading"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="break-heading" className="font-bold" aria-live="polite">
            {activity.onBreak
              ? activity.breakSeconds >= 120
                ? "Return whenever you feel ready"
                : "A little breathing room"
              : "Ready for a short break?"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {activity.onBreak
              ? "Rest your eyes, stretch, or take a few comfortable breaths. Your task timer stays paused."
              : "You can stretch or look away for two minutes, or keep going at your own pace."}
          </p>
        </div>
        {activity.onBreak ? (
          <Button
            onClick={() => {
              const durationSeconds = activity.endBreak();
              shown.current = false;
              track("break_action", { action: "return", durationSeconds });
              document
                .querySelector<HTMLButtonElement>("[data-offer-break]")
                ?.focus({ preventScroll: true });
            }}
          >
            Return to workspace
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void start()}>
              Start 2-minute break
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => dismiss(true)}
            >
              Snooze 5 minutes
            </Button>
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => dismiss(false)}
            >
              Keep going
            </Button>
          </div>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="mx-auto mt-2 max-w-5xl text-sm text-destructive"
        >
          {error}
        </p>
      )}
    </aside>
  );
}
