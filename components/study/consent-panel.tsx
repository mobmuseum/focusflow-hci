"use client";
import { useState } from "react";
import { useStudy } from "@/components/study/study-provider";
import { Button } from "@/components/ui/button";
import { studyRequest } from "@/lib/study-client";
import { track } from "@/lib/telemetry";
import type { StudyStatus } from "@/lib/study";
export function ConsentPanel({
  rejoin = false,
  onCancel,
}: {
  rejoin?: boolean;
  onCancel?: () => void;
}) {
  const { status, adopt } = useStudy();
  const [agreed, setAgreed] = useState(false);
  const [adult, setAdult] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function consent() {
    setBusy(true);
    setError("");
    try {
      adopt(
        await studyRequest<StudyStatus>("/api/study/consent", "POST", {
          action: rejoin ? "rejoin" : "consent",
          version: status.config.version,
          agreed,
          adult,
          sharing,
        }),
      );
      track("study_consent_changed", {
        action: rejoin ? "rejoin" : "consent",
        version: status.config.version,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Consent could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  const config = status.config;
  return (
    <section
      className="panel max-w-4xl p-6 sm:p-8"
      aria-labelledby="consent-heading"
    >
      <h2 id="consent-heading" tabIndex={-1} className="text-xl font-bold">
        {rejoin ? "Rejoin study" : config.title}
      </h2>
      {rejoin && (
        <p className="mt-3 leading-relaxed">
          Review the current information for {config.title} and give fresh
          consent to take part again. Your previous withdrawal remains recorded.
          Deleted study data will not be restored. The researcher will need to
          assign your study version again before you can start a new session.
        </p>
      )}
      {!config.enrollmentOpen && (
        <p role="status" className="mt-3 rounded-md border bg-tint p-4 text-sm">
          Enrollment is closed. You can continue using your personal reading and
          task workspace.
        </p>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        Study information · version {config.version || "draft"}. Please read
        before choosing.
      </p>
      <div className="mt-5 whitespace-pre-line leading-relaxed">
        {config.consentText ||
          "The researcher has not configured the participant information yet."}
      </div>
      <dl className="mt-5 space-y-3 rounded-md border p-4 text-sm">
        <div>
          <dt className="font-semibold">Researcher contact</dt>
          <dd className="mt-1 whitespace-pre-line">
            {config.researcherContact || "Not configured"}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Study retention</dt>
          <dd>
            {config.retentionDays
              ? `${config.retentionDays} days after consent`
              : "Not configured"}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Withdrawal</dt>
          <dd className="mt-1 whitespace-pre-line">
            {config.withdrawalPolicy || "Not configured"}
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-sm">
        <a
          className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          href="https://ai.google.dev/gemini-api/terms"
          target="_blank"
          rel="noreferrer"
        >
          Google Gemini API data-use terms (opens a new tab)
        </a>
      </p>
      <fieldset
        disabled={!config.enrollmentOpen || busy}
        className="mt-4 space-y-3"
      >
        <legend className="font-semibold">Your choice</legend>
        <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
          <input
            type="checkbox"
            checked={adult}
            onChange={(event) => setAdult(event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-primary"
          />
          I am 18 or older.
        </label>
        <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
          <input
            type="checkbox"
            checked={sharing}
            onChange={(event) => setSharing(event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-primary"
          />
          I understand that requesting a study quiz shares only my chosen
          reading excerpt for researcher review and Google AI drafting.
        </label>
        <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-primary"
          />
          I have read this information and voluntarily agree to participate.
        </label>
        <Button
          disabled={!agreed || !adult || !sharing}
          onClick={() => void consent()}
        >
          {rejoin ? "Agree and rejoin study" : "Agree and join study"}
        </Button>
      </fieldset>
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
          className="mt-3"
        >
          Cancel rejoining
        </Button>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
