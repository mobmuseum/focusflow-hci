"use client";
import { useState } from "react";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { Button } from "@/components/ui/button";
import {
  workloadLabels,
  type CheckinScores,
  type WorkloadItem,
} from "@/lib/adaptive-engine";

export function WorkloadCheckin({ items }: { items: readonly WorkloadItem[] }) {
  const adaptive = useAdaptive();
  const [scores, setScores] = useState<CheckinScores>({});
  const [index, setIndex] = useState(0);
  const item = items[index]!;
  async function answer(value: number) {
    const next = { ...scores, [item]: value };
    setScores(next);
    if (index < items.length - 1) setIndex(index + 1);
    else await adaptive.submitCheckin(next);
  }
  return (
    <section
      className="rounded-lg border bg-card p-5"
      aria-labelledby="checkin-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="checkin-heading" className="text-lg font-bold">
          A quick check-in
        </h2>
        <span className="text-xs text-muted-foreground">
          {index + 1} of {items.length} · optional
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        This helps suggest a layout. It is not a clinical assessment.
      </p>
      <fieldset disabled={adaptive.busy} className="mt-4">
        <legend className="font-semibold" aria-live="polite">
          {workloadLabels[item]}
        </legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <Button
              key={value}
              variant="outline"
              className="min-w-11"
              aria-label={`${value}${value === 1 ? " · very low" : value === 5 ? " · very high" : ""}`}
              onClick={() => void answer(value)}
            >
              {value}
            </Button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          1 = very low · 5 = very high
        </p>
      </fieldset>
      {adaptive.error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {adaptive.error}
        </p>
      )}
      <Button
        variant="ghost"
        className="mt-2"
        disabled={adaptive.busy}
        onClick={adaptive.skipCheckin}
      >
        Skip check-in
      </Button>
    </section>
  );
}
