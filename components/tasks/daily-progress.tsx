"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { browserTimeZone, type DailyProgress as Progress } from "@/lib/tasks";
import {
  taskRequest,
  taskErrorCode,
  taskErrorMessage,
} from "@/lib/task-client";
import { track } from "@/lib/telemetry";
import { useApp } from "@/components/app-provider";
import { conditionPolicy } from "@/lib/condition";
import { ProgressRing } from "@/components/tasks/progress-ring";
import { Button } from "@/components/ui/button";
export function DailyProgress({ refreshKey = 0 }: { refreshKey?: number }) {
  const allowed = conditionPolicy(
    useApp().identity.participant.condition,
  ).momentum;
  const [progress, setProgress] = useState<Progress | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const value = await taskRequest<Progress>(
        `/api/tasks/progress?timeZone=${encodeURIComponent(browserTimeZone())}`,
      );
      if (current === sequence.current) {
        setProgress(value);
        setError("");
      }
    } catch {
      if (current === sequence.current)
        setError(
          "Today's progress could not be loaded. Your completed steps are still saved.",
        );
    }
  }, []);
  useEffect(() => {
    if (!allowed) return;
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60000);
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
      invalidate();
    };
  }, [allowed, refreshKey, refresh, invalidate]);
  if (!allowed) return null;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const goal = Number(new FormData(event.currentTarget).get("goal"));
    setBusy(true);
    sequence.current++;
    try {
      const value = await taskRequest<Progress>(
        "/api/tasks/progress",
        "PATCH",
        { goal, timeZone: browserTimeZone() },
      );
      setProgress(value);
      setEditing(false);
      setError("");
      track("task_goal_changed", { goal });
    } catch (cause) {
      setError(taskErrorMessage(cause));
      track("task_action_failed", {
        action: "goal",
        code: taskErrorCode(cause),
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel p-6" aria-labelledby="daily-progress-heading">
      <h2 id="daily-progress-heading" className="text-lg font-bold">
        Today&apos;s momentum
      </h2>
      {progress ? (
        <div className="mt-5 flex items-center gap-5">
          <ProgressRing
            completed={progress.completed}
            total={progress.goal}
            label="Daily step goal"
          />
          <div>
            <p className="font-semibold" role="status" aria-live="polite">
              {progress.completed} of {progress.goal} steps today
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {progress.completed >= progress.goal
                ? "Your daily goal is complete. Choose your next pace."
                : "Every completed step counts. Choose a goal that fits today."}
            </p>
          </div>
        </div>
      ) : (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Loading today&apos;s steps…
        </p>
      )}
      {editing && progress ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => void save(event)}
        >
          <label className="text-sm font-semibold">
            Daily step goal
            <input
              name="goal"
              type="number"
              className="field mt-2 max-w-28"
              min={1}
              max={50}
              defaultValue={progress.goal}
              required
              disabled={busy}
            />
          </label>
          <Button disabled={busy}>Save goal</Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <Button
          variant="ghost"
          className="mt-4"
          disabled={!progress}
          onClick={() => setEditing(true)}
        >
          Adjust daily goal
        </Button>
      )}
      {error && (
        <div className="mt-3">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="ghost" onClick={() => void refresh()}>
            Retry progress
          </Button>
        </div>
      )}
    </section>
  );
}
