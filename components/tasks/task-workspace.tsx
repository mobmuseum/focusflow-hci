"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { conditionPolicy } from "@/lib/condition";
import {
  browserTimeZone,
  progressOf,
  type StudyTask,
  type TaskMutation,
} from "@/lib/tasks";
import {
  taskRequest,
  taskErrorCode,
  taskErrorMessage,
} from "@/lib/task-client";
import { track } from "@/lib/telemetry";
import { StepCard } from "@/components/tasks/step-card";
import { StepEditor } from "@/components/tasks/step-editor";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
type WithoutRevision<T> = T extends unknown
  ? Omit<T, "version" | "timeZone">
  : never;
type Action = WithoutRevision<TaskMutation>;
export function TaskWorkspace({ initialTask }: { initialTask: StudyTask }) {
  const policy = conditionPolicy(useApp().identity.participant.condition);
  const [task, setTask] = useState(initialTask);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const opened = useRef("");
  useEffect(() => {
    if (opened.current !== task.id) {
      opened.current = task.id;
      track("task_opened", { taskId: task.id });
    }
  }, [task.id]);
  async function mutate(action: Action): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await taskRequest<{ task: StudyTask }>(
        `/api/tasks/${task.id}`,
        "PATCH",
        { ...action, version: task.version, timeZone: browserTimeZone() },
      );
      setTask(result.task);
      if (action.action === "complete") {
        track("step_completed", {
          taskId: task.id,
          stepId: action.stepId,
          completed: action.completed,
        });
        setStatus(
          action.completed
            ? "Step complete. A little progress counts."
            : "Step marked as unfinished.",
        );
      } else {
        track("task_changed", {
          taskId: task.id,
          action: action.action,
          steps: result.task.steps.length,
        });
        setStatus(
          action.action === "reorder" ? "Step order saved." : "Plan saved.",
        );
      }
      return true;
    } catch (cause) {
      setError(taskErrorMessage(cause));
      track("task_action_failed", {
        action: "save",
        code: taskErrorCode(cause),
      });
      return false;
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      await mutate({
        action: "rename",
        title: String(new FormData(event.currentTarget).get("title")).trim(),
      })
    )
      setRenaming(false);
  }
  async function reload() {
    setBusy(true);
    try {
      const result = await taskRequest<{ task: StudyTask }>(
        `/api/tasks/${task.id}`,
      );
      setTask(result.task);
      setError("");
      setStatus("Latest plan loaded.");
    } catch (cause) {
      setError(taskErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  const progress = progressOf(task.steps);
  return (
    <main id="main-content" className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
      <Link
        href="/tasks"
        className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground"
      >
        <Icon name="back" />
        All tasks
      </Link>
      <section className="panel p-6 sm:p-8" aria-labelledby="task-heading">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-secondary">Your plan</p>
            <h1
              id="task-heading"
              className="mt-3 break-words text-3xl font-bold"
            >
              {task.title}
            </h1>
            <p className="mt-3 text-sm text-muted-foreground">
              {progress.completed} of {progress.total} steps complete · About{" "}
              {task.steps.reduce((sum, step) => sum + step.estMinutes, 0)} min
              estimated
            </p>
          </div>
          {policy.decompose && task.source === "ai" && (
            <span className="rounded-full border bg-tint px-3 py-1 text-xs font-semibold text-primary">
              AI-generated · reviewed by you
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          className="mt-3"
          disabled={busy}
          onClick={() => setRenaming(!renaming)}
        >
          Rename task
        </Button>
        {renaming && (
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(event) => void rename(event)}
          >
            <label className="min-w-0 flex-1 text-sm font-semibold">
              Task title
              <input
                name="title"
                className="field mt-2"
                defaultValue={task.title}
                required
                maxLength={160}
                disabled={busy}
              />
            </label>
            <Button disabled={busy}>Save title</Button>
          </form>
        )}
      </section>
      <p
        className="my-4 min-h-6 text-sm text-secondary"
        role="status"
        aria-live="polite"
      >
        {status}
      </p>
      {error && (
        <div className="mb-4 rounded-md border border-destructive p-4">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button
            variant="outline"
            className="mt-3"
            disabled={busy}
            onClick={() => void reload()}
          >
            Reload latest plan
          </Button>
        </div>
      )}
      <ol className="space-y-3" aria-label="Task steps">
        {task.steps.map((step, index) => (
          <StepCard
            key={step.id}
            step={step}
            index={index}
            count={task.steps.length}
            busy={busy}
            onSave={(value) =>
              mutate({ action: "edit", stepId: step.id, ...value })
            }
            onRemove={() => mutate({ action: "remove", stepId: step.id })}
            onMove={(offset) => {
              const ids = task.steps.map((item) => item.id);
              [ids[index], ids[index + offset]] = [
                ids[index + offset]!,
                ids[index]!,
              ];
              return mutate({ action: "reorder", stepIds: ids });
            }}
            onComplete={(completed) =>
              void mutate({ action: "complete", stepId: step.id, completed })
            }
          />
        ))}
      </ol>
      {adding ? (
        <section className="panel mt-4 p-5" aria-label="New step">
          <StepEditor
            initial={{ text: "", estMinutes: 5 }}
            busy={busy}
            onCancel={() => setAdding(false)}
            onSave={async (value) => {
              const saved = await mutate({ action: "add", ...value });
              if (saved) setAdding(false);
              return saved;
            }}
          />
        </section>
      ) : (
        <Button
          variant="outline"
          className="mt-4 w-full border-dashed"
          disabled={busy || task.steps.length >= 20}
          onClick={() => setAdding(true)}
        >
          Add a step
        </Button>
      )}
      {policy.decompose && (
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
          AI plans and time estimates can miss requirements. Keep reviewing the
          assignment as you work.
        </p>
      )}
    </main>
  );
}
