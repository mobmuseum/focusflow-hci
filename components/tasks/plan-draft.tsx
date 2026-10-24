"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createTaskSchema,
  type TaskPlan,
  type StepContent,
  type StudyTask,
} from "@/lib/tasks";
import {
  taskRequest,
  taskErrorCode,
  taskErrorMessage,
} from "@/lib/task-client";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { StepCard } from "@/components/tasks/step-card";
export function PlanDraft({
  plan,
  source,
  onDiscard,
}: {
  plan: TaskPlan;
  source: "manual" | "ai";
  onDiscard: () => void;
}) {
  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const counter = useRef(plan.steps.length);
  const [title, setTitle] = useState(plan.title);
  const [steps, setSteps] = useState(() =>
    plan.steps.map((step, index) => ({ ...step, id: `draft-${index}` })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (root.current?.querySelector("form")) {
      setError(
        "Save or cancel the step you are editing before saving the plan.",
      );
      return;
    }
    const input = createTaskSchema.safeParse({
      title,
      source,
      steps: steps.map(({ text, estMinutes }) => ({ text, estMinutes })),
    });
    if (!input.success) {
      setError("Give the plan a title and describe each step before saving.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { task } = await taskRequest<{ task: StudyTask }>(
        "/api/tasks",
        "POST",
        input.data,
      );
      track("task_created", {
        taskId: task.id,
        source,
        steps: task.steps.length,
      });
      router.push(`/tasks/${task.id}`);
      router.refresh();
    } catch (cause) {
      setError(taskErrorMessage(cause));
      track("task_action_failed", {
        action: "create",
        code: taskErrorCode(cause),
      });
      setBusy(false);
    }
  }
  function changed(action: "add" | "edit" | "remove" | "reorder") {
    track("task_draft_changed", { action });
    setError("");
  }
  return (
    <section ref={root} aria-labelledby="draft-heading" className="space-y-4">
      <div className="panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="draft-heading" className="text-xl font-bold">
            Review your plan
          </h2>
          {source === "ai" && (
            <span className="rounded-full border bg-tint px-3 py-1 text-xs font-semibold text-primary">
              AI-generated
            </span>
          )}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Edit the steps and estimates to fit your assignment. Save the plan
          when it feels useful.
        </p>
        <label className="mt-4 block text-sm font-semibold">
          Task title
          <input
            className="field mt-2"
            value={title}
            maxLength={160}
            required
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
      </div>
      <ol className="space-y-3" aria-label="Draft steps">
        {steps.map((step, index) => (
          <StepCard
            key={step.id}
            step={step}
            index={index}
            count={steps.length}
            busy={busy}
            onSave={async (value: StepContent) => {
              setSteps((items) =>
                items.map((item) =>
                  item.id === step.id ? { ...item, ...value } : item,
                ),
              );
              changed("edit");
              return true;
            }}
            onRemove={async () => {
              setSteps((items) => items.filter((item) => item.id !== step.id));
              changed("remove");
              return true;
            }}
            onMove={async (offset) => {
              setSteps((items) => {
                const result = [...items];
                [result[index], result[index + offset]] = [
                  result[index + offset]!,
                  result[index]!,
                ];
                return result;
              });
              changed("reorder");
              return true;
            }}
          />
        ))}
      </ol>
      <Button
        variant="outline"
        className="w-full border-dashed"
        disabled={busy || steps.length >= 20}
        onClick={() => {
          setSteps((items) => [
            ...items,
            { id: `draft-${counter.current++}`, text: "", estMinutes: 5 },
          ]);
          changed("add");
        }}
      >
        Add a step
      </Button>
      <div className="panel p-5">
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? "Saving plan…" : "Save plan"}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onDiscard}>
            Discard draft
          </Button>
        </div>
      </div>
    </section>
  );
}
