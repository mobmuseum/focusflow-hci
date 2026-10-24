"use client";
import { useId, useRef, useState } from "react";
import type { StepContent } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StepEditor } from "@/components/tasks/step-editor";
export function StepCard({
  step,
  index,
  count,
  busy,
  active,
  onSave,
  onRemove,
  onMove,
  onComplete,
  onStart,
  minimal = false,
}: {
  step: StepContent & { completed?: boolean };
  index: number;
  count: number;
  busy: boolean;
  active?: boolean;
  onSave: (value: StepContent) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
  onMove: (offset: number) => Promise<boolean>;
  onComplete?: (completed: boolean) => void;
  onStart?: () => void;
  minimal?: boolean;
}) {
  const id = useId();
  const [editing, setEditing] = useState(!step.text);
  const [removing, setRemoving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  function closeEdit() {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  }
  return (
    <li
      className={cn(
        "rounded-lg border bg-card p-4 shadow-calm sm:p-5",
        active && "border-primary bg-tint",
      )}
    >
      {editing ? (
        <StepEditor
          initial={step}
          busy={busy}
          onCancel={closeEdit}
          onSave={async (value) => {
            const saved = await onSave(value);
            if (saved) closeEdit();
            return saved;
          }}
        />
      ) : (
        <>
          <div className="flex items-start gap-3">
            {onComplete ? (
              <label
                className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md border border-input bg-card"
                htmlFor={id}
              >
                <input
                  id={id}
                  type="checkbox"
                  className="h-5 w-5"
                  checked={!!step.completed}
                  disabled={busy}
                  aria-label={`Complete step ${index + 1}`}
                  onChange={(event) => onComplete(event.target.checked)}
                />
              </label>
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold text-primary">
                {index + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "whitespace-pre-wrap break-words leading-relaxed",
                  step.completed && "text-muted-foreground line-through",
                )}
              >
                {step.text || "Describe your next step"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                About {step.estMinutes} min
              </p>
            </div>
            {step.completed && (
              <Icon name="check" className="mt-2 shrink-0 text-secondary" />
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2">
            {!minimal && (
              <>
                <Button
                  ref={editButton}
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Edit step ${index + 1}`}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy || index === 0}
                  aria-label={`Move step ${index + 1} up`}
                  onClick={() => void onMove(-1)}
                >
                  <Icon name="up" />
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy || index === count - 1}
                  aria-label={`Move step ${index + 1} down`}
                  onClick={() => void onMove(1)}
                >
                  <Icon name="down" />
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy || count <= 1}
                  aria-label={`Remove step ${index + 1}`}
                  onClick={() => setRemoving(true)}
                >
                  Remove
                </Button>
              </>
            )}
            {onStart && !step.completed && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={onStart}
                aria-label={`Work on step ${index + 1}`}
                className="ml-auto"
              >
                <Icon name="play" />
                Work on this
              </Button>
            )}
          </div>
        </>
      )}
      {removing && (
        <div className="mt-3 rounded-md border bg-muted p-3">
          <p className="text-sm">Remove this step from the plan?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void onRemove()}
            >
              Remove step
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setRemoving(false)}
            >
              Keep step
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
