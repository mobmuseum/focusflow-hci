"use client";
import { useState, type FormEvent } from "react";
import {
  tlxItems,
  tlxLabels,
  type TlxRatings,
  type StudyStatus,
} from "@/lib/study";
import { studyRequest } from "@/lib/study-client";
import { track, flushTelemetry } from "@/lib/telemetry";
import { useStudy } from "@/components/study/study-provider";
import { Button } from "@/components/ui/button";
export function TlxForm({ sessionId }: { sessionId: string }) {
  const { adopt } = useStudy();
  const [ratings, setRatings] = useState<Partial<TlxRatings>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await studyRequest<StudyStatus>(
        "/api/study/sessions",
        "POST",
        { action: "tlx", sessionId, ratings },
      );
      track("study_tlx_submitted", {});
      await flushTelemetry();
      adopt(result);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The form could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel p-6 sm:p-8" aria-labelledby="tlx-heading">
      <h2 id="tlx-heading" tabIndex={-1} className="text-xl font-bold">
        Post-session workload · Raw TLX
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Think about the session you just finished. Answer all six items from 0
        to 100, in steps of 5. No answer is preselected. This form is separate
        from the short check-ins.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy} className="mt-6 space-y-6">
          {tlxItems.map((item) => (
            <label key={item} className="block text-sm">
              <span className="block font-semibold">
                {tlxLabels[item].title}
              </span>
              <span
                id={`tlx-${item}-question`}
                className="mt-1 block text-muted-foreground"
              >
                {tlxLabels[item].question}
              </span>
              <select
                className="field mt-3 max-w-sm"
                required
                aria-label={tlxLabels[item].title}
                aria-describedby={`tlx-${item}-question tlx-${item}-scale`}
                value={ratings[item] ?? ""}
                onChange={(event) =>
                  setRatings({ ...ratings, [item]: Number(event.target.value) })
                }
              >
                <option value="" disabled>
                  Choose a rating
                </option>
                {Array.from({ length: 21 }, (_, index) => index * 5).map(
                  (value) => (
                    <option key={value} value={value}>
                      {value}
                      {value === 0
                        ? ` — ${tlxLabels[item].low}`
                        : value === 100
                          ? ` — ${tlxLabels[item].high}`
                          : ""}
                    </option>
                  ),
                )}
              </select>
              <span
                id={`tlx-${item}-scale`}
                className="mt-2 block text-xs text-muted-foreground"
              >
                0 = {tlxLabels[item].low} · 100 = {tlxLabels[item].high}
              </span>
            </label>
          ))}
          <Button>Submit workload ratings</Button>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
