"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Button } from "@/components/ui/button";
import { conditionSchema } from "@/lib/condition";
import { flushTelemetry, track } from "@/lib/telemetry";
export function ConditionControl({ enabled }: { enabled: boolean }) {
  const { identity } = useApp();
  const [condition, setCondition] = useState(identity.participant.condition);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (enabled)
      void fetch("/api/study")
        .then((response) => response.json())
        .then((state) => setEnrolled(!!state.enrollment))
        .catch(() => setEnrolled(true));
  }, [enabled]);
  if (!enabled || enrolled) return null;
  async function save() {
    setBusy(true);
    setError("");
    try {
      if (!(await flushTelemetry())) throw new Error();
      const response = await fetch("/api/participant", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ condition }),
      });
      if (!response.ok) throw new Error();
      track("condition_changed", { condition });
      await flushTelemetry();
      window.location.reload();
    } catch {
      setError("The condition could not be changed. Please try again.");
      setBusy(false);
    }
  }
  return (
    <section
      className="panel mt-8 max-w-xl p-6"
      aria-labelledby="condition-title"
    >
      <h2 id="condition-title" className="text-lg font-bold">
        Local study testing
      </h2>
      <p className="my-3 text-sm text-muted-foreground">
        Baseline uses the plain reader and editable task checklists, with AI,
        rings, timers and focus mode disabled. This control is only available
        when local condition switching is enabled.
      </p>
      <label htmlFor="condition" className="text-sm font-semibold">
        Participant condition
      </label>
      <select
        id="condition"
        className="field my-3"
        value={condition}
        disabled={!ready || busy}
        onChange={(event) =>
          setCondition(conditionSchema.parse(event.target.value))
        }
      >
        <option value="focusflow">FocusFlow</option>
        <option value="baseline">Baseline</option>
      </select>
      <Button
        disabled={
          !ready || busy || condition === identity.participant.condition
        }
        onClick={() => void save()}
      >
        Apply condition
      </Button>
      <p className="mt-2 text-sm text-destructive" role="alert">
        {error}
      </p>
    </section>
  );
}
