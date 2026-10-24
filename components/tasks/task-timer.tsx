"use client";
import Link from "next/link";
import type { StudyTask } from "@/lib/tasks";
import { timerLabel } from "@/lib/timer";
import { cn } from "@/lib/utils";
import type { useTaskTimer } from "@/components/tasks/use-task-timer";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
export function TaskTimerPanel({
  task,
  clock,
}: {
  task: StudyTask;
  clock: ReturnType<typeof useTaskTimer>;
}) {
  const { timer, remaining, ready, busy, error, command } = clock;
  const other =
    !!timer &&
    timer.taskId !== task.id &&
    (timer.state === "running" || timer.state === "paused") &&
    remaining > 0;
  const current = timer?.taskId === task.id ? timer : null;
  const step = task.steps.find((item) => item.id === current?.stepId);
  const next = task.steps.find((item) => !item.completed);
  const state = current?.state ?? "idle";
  const fraction = current
    ? Math.max(0, Math.min(1, remaining / current.durationMs))
    : 1;
  return (
    <section
      id="task-timer"
      className="panel p-6"
      aria-labelledby="timer-heading"
      tabIndex={-1}
    >
      <h2
        id="timer-heading"
        className="flex items-center gap-2 text-lg font-bold"
      >
        <Icon name="timer" className="text-secondary" />
        Work timer
      </h2>
      {!ready && !error ? (
        <p className="mt-3 text-sm" role="status">
          Loading timer…
        </p>
      ) : other ? (
        <div className="mt-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            You have a timer in another task. Reset it there before starting
            another.
          </p>
          <Link
            href={`/tasks/${timer!.taskId}`}
            className="mt-3 inline-flex min-h-11 items-center font-semibold text-primary"
          >
            Open that task
            <Icon name="arrow" />
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-3 break-words text-sm leading-relaxed text-muted-foreground">
            {state === "idle"
              ? "Choose an unfinished step for a quiet work block."
              : step?.text}
          </p>
          {current && state !== "idle" && (
            <>
              <div className="mt-5 flex items-end justify-between gap-3">
                <p role="status" className="text-sm font-semibold">
                  {state === "running"
                    ? "Working"
                    : state === "paused"
                      ? "Paused"
                      : "Timebox complete"}
                </p>
                <span
                  role="timer"
                  aria-live="off"
                  aria-label={`${timerLabel(remaining)} remaining`}
                  className="font-mono text-2xl tabular-nums"
                >
                  {timerLabel(remaining)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Time remaining"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(fraction * 100)}
                aria-valuetext={`${Math.ceil(remaining / 60000)} minutes remaining`}
                className="mt-4 h-4 overflow-hidden rounded-full border border-input bg-muted"
              >
                <div
                  className={cn(
                    "h-full",
                    fraction > 0.5 ? "bg-secondary" : "bg-primary",
                  )}
                  style={{ width: `${fraction * 100}%` }}
                />
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {state === "finished"
                  ? "You can keep working or choose another step. Time passing does not mark a step complete."
                  : "Pause whenever you need. This timer stays accurate when you switch tabs."}
              </p>
            </>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {state === "running" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void command("pause")}
              >
                <Icon name="pause" />
                Pause timer
              </Button>
            )}
            {state === "paused" && (
              <Button
                disabled={busy || clock.onBreak}
                onClick={() => void command("resume")}
              >
                <Icon name="play" />
                Resume timer
              </Button>
            )}
            {current && state !== "idle" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void command("reset")}
              >
                Reset timer
              </Button>
            )}
            {(state === "idle" || state === "finished") && next && (
              <Button
                disabled={busy || !ready || clock.onBreak}
                onClick={() => void command("start", next.id)}
              >
                <Icon name="play" />
                Start next step ({next.estMinutes} min)
              </Button>
            )}
          </div>
        </>
      )}
      {error && (
        <div className="mt-4">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void clock.reload()}
          >
            Reload timer
          </Button>
        </div>
      )}
    </section>
  );
}
