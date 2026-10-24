"use client";
import { useState, type FormEvent } from "react";
import { studyConfigSchema, type StudyConfig } from "@/lib/study";
import { studyRequest } from "@/lib/study-client";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
export function StudyConfigForm({
  initial,
  onSaved,
}: {
  initial: StudyConfig;
  onSaved: () => void;
}) {
  const [config, setConfig] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { version, ...draft } = config;
      const result = await studyRequest<{ config: StudyConfig }>(
        "/api/study/config",
        "PATCH",
        { version, config: studyConfigSchema.parse(draft) },
      );
      setConfig(result.config);
      setSaved(true);
      track("study_researcher_action", { action: "config" });
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Settings could not save.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel p-6 sm:p-8"
      aria-labelledby="study-config-heading"
    >
      <h2 id="study-config-heading" className="text-xl font-bold">
        Study information & enrollment
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        The course-study draft needs your review, including contact details and
        privacy choices. Saving creates a new consent version. Active sessions
        must finish first; existing participants must agree to revised
        information before another session.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy} className="mt-5 space-y-4">
          <label className="block text-sm font-semibold">
            Study title
            <input
              className="field mt-2"
              required
              maxLength={160}
              value={config.title}
              onChange={(event) => {
                setConfig({ ...config, title: event.target.value });
                setSaved(false);
              }}
            />
          </label>
          <label className="block text-sm font-semibold">
            Participant consent wording
            <textarea
              className="field mt-2 min-h-80 font-normal leading-relaxed"
              required
              maxLength={20000}
              value={config.consentText}
              onChange={(event) => {
                setConfig({ ...config, consentText: event.target.value });
                setSaved(false);
              }}
            />
          </label>
          <label className="block text-sm font-semibold">
            Researcher contact
            <textarea
              className="field mt-2 min-h-24 font-normal"
              required
              maxLength={1000}
              value={config.researcherContact}
              onChange={(event) =>
                setConfig({ ...config, researcherContact: event.target.value })
              }
            />
          </label>
          <label className="block max-w-xs text-sm font-semibold">
            Retention in days
            <input
              className="field mt-2"
              type="number"
              min={1}
              max={3650}
              required
              value={config.retentionDays ?? ""}
              onChange={(event) =>
                setConfig({
                  ...config,
                  retentionDays: event.target.value
                    ? Number(event.target.value)
                    : null,
                })
              }
            />
          </label>
          <label className="block text-sm font-semibold">
            Withdrawal information
            <textarea
              className="field mt-2 min-h-24 font-normal"
              required
              maxLength={5000}
              value={config.withdrawalPolicy}
              onChange={(event) =>
                setConfig({ ...config, withdrawalPolicy: event.target.value })
              }
            />
          </label>
          <label className="block text-sm font-semibold">
            On withdrawal
            <select
              className="field mt-2"
              required
              value={config.withdrawalAction ?? ""}
              onChange={(event) =>
                setConfig({
                  ...config,
                  withdrawalAction:
                    event.target.value === "retain" ? "retain" : "delete",
                })
              }
            >
              <option value="" disabled>
                Choose a policy
              </option>
              <option value="delete">Delete app-held study records</option>
              <option value="retain">
                Keep previous records until expiry; stop collection and exports
              </option>
            </select>
          </label>
          <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={config.enrollmentOpen}
              onChange={(event) =>
                setConfig({ ...config, enrollmentOpen: event.target.checked })
              }
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
            />
            Open enrollment
          </label>
          <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
            />
            I reviewed this wording, contact information, retention and
            withdrawal policy for this course study.
          </label>
          <Button disabled={!reviewed}>Save study information</Button>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="mt-3 text-sm text-secondary">
          {saved ? `Study information saved · version ${config.version}.` : ""}
        </p>
      </form>
    </section>
  );
}
