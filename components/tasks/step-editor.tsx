"use client";
import { useId, useState, type FormEvent } from "react";
import { stepContentSchema, type StepContent } from "@/lib/tasks";
import { Button } from "@/components/ui/button";
export function StepEditor({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: StepContent;
  busy: boolean;
  onSave: (step: StepContent) => Promise<boolean>;
  onCancel: () => void;
}) {
  const id = useId();
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = stepContentSchema.safeParse({
      text: form.get("text"),
      estMinutes: Number(form.get("minutes")),
    });
    if (!parsed.success) {
      setError(
        "Describe the step and choose an estimate from 5 to 25 minutes.",
      );
      return;
    }
    await onSave(parsed.data);
  }
  return (
    <form onSubmit={submit} className="w-full space-y-3">
      <label className="block text-sm font-semibold" htmlFor={`${id}-text`}>
        Step description
      </label>
      <textarea
        id={`${id}-text`}
        name="text"
        className="field min-h-24 resize-y"
        maxLength={1000}
        required
        defaultValue={initial.text}
        disabled={busy}
        autoFocus
      />
      <label className="block text-sm font-semibold" htmlFor={`${id}-minutes`}>
        Estimated minutes
      </label>
      <input
        id={`${id}-minutes`}
        name="minutes"
        type="number"
        min={5}
        max={25}
        step={1}
        required
        defaultValue={initial.estMinutes}
        className="field max-w-32"
        disabled={busy}
      />
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy}>Save step</Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel edit
        </Button>
      </div>
    </form>
  );
}
