"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { Button } from "@/components/ui/button";
import type { AdaptivePreferences } from "@/lib/adaptive-engine";

export function AdaptiveSettings() {
  const adaptive = useAdaptive();
  const [draft, setDraft] = useState(adaptive.preferences);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setDraft(adaptive.preferences);
  }, [adaptive.preferences]);
  if (!adaptive.enabled) return null;
  function change<K extends keyof AdaptivePreferences>(
    key: K,
    value: AdaptivePreferences[K],
  ) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(await adaptive.savePreferences(draft));
  }
  return (
    <section
      className="panel mt-8 max-w-4xl p-6 sm:p-8"
      aria-labelledby="adaptive-settings-title"
    >
      <h2 id="adaptive-settings-title" className="text-xl font-bold">
        Check-ins & gentle pacing
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Reminders count active time in a reading or task workspace. Time away
        and inactivity over two minutes do not count. You can always skip a
        prompt.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={adaptive.busy} className="mt-5 space-y-5">
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={draft.mode === "automatic"}
              onChange={(event) =>
                change("mode", event.target.checked ? "automatic" : "manual")
              }
              className="h-5 w-5 accent-primary"
            />
            Allow automatic layout changes
          </label>
          <p className="text-sm text-muted-foreground">
            Optional rules use recent ratings and counts of inactivity, tab
            changes and scroll reversals. Picking a layout yourself pauses
            automatic changes. Reading preferences stay yours.
          </p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={draft.checkins}
              onChange={(event) => change("checkins", event.target.checked)}
              className="h-5 w-5 accent-primary"
            />
            Workload check-ins
          </label>
          <label className="block max-w-xs text-sm font-semibold">
            Minutes between check-ins
            <input
              className="field mt-2"
              type="number"
              min={5}
              max={60}
              required
              value={draft.checkinMinutes}
              onChange={(event) =>
                change("checkinMinutes", Number(event.target.value))
              }
            />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={draft.breaks}
              onChange={(event) => change("breaks", event.target.checked)}
              className="h-5 w-5 accent-primary"
            />
            Gentle break reminders
          </label>
          <label className="block max-w-xs text-sm font-semibold">
            Minutes before a break reminder
            <input
              className="field mt-2"
              type="number"
              min={5}
              max={90}
              required
              value={draft.breakMinutes}
              onChange={(event) =>
                change("breakMinutes", Number(event.target.value))
              }
            />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={draft.recovery}
              onChange={(event) => change("recovery", event.target.checked)}
              className="h-5 w-5 accent-primary"
            />
            Welcome-back reading cards
          </label>
          <p className="text-sm text-muted-foreground">
            Show your place after a break or at least a minute away. AI
            takeaways are generated only when you request them.
          </p>
          <Button>Save pacing preferences</Button>
        </fieldset>
        {adaptive.error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {adaptive.error}
          </p>
        )}
        <p role="status" className="mt-3 text-sm text-secondary">
          {saved ? "Pacing preferences saved." : ""}
        </p>
      </form>
    </section>
  );
}
