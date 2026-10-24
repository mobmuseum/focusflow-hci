"use client";
import { useEffect, useRef, useState } from "react";
import { importFile } from "@/lib/document-import";
import { generatedPlanSchema, type TaskPlan } from "@/lib/tasks";
import {
  taskRequest,
  taskErrorCode,
  taskErrorMessage,
} from "@/lib/task-client";
import { track } from "@/lib/telemetry";
import { useApp } from "@/components/app-provider";
import { conditionPolicy } from "@/lib/condition";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
export function BriefForm({
  reviewing,
  onDraft,
}: {
  reviewing: boolean;
  onDraft: (plan: TaskPlan, source: "manual" | "ai") => void;
}) {
  const allowed = conditionPolicy(
    useApp().identity.participant.condition,
  ).decompose;
  const [brief, setBrief] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function generate() {
    if (!allowed || reviewing || busy) return;
    if (brief.trim().length < 10) {
      setError("Paste at least 10 characters from your assignment brief.");
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError("");
    setStatus("Building a plan to review…");
    track("decompose_requested", { characters: brief.trim().length });
    try {
      const response = await taskRequest<{ plan: TaskPlan; cached: boolean }>(
        "/api/decompose",
        "POST",
        { brief },
        controller.signal,
      );
      const plan = generatedPlanSchema.parse(response.plan);
      track("decompose_completed", {
        steps: plan.steps.length,
        cached: response.cached,
      });
      onDraft(plan, "ai");
      setStatus("Your draft is ready to review.");
    } catch (cause) {
      const code = taskErrorCode(cause);
      track("decompose_failed", {
        code: controller.signal.aborted
          ? "cancelled"
          : code === "conflict"
            ? "invalid"
            : code,
      });
      setError(
        controller.signal.aborted
          ? "Generation stopped. Your brief is still here."
          : taskErrorMessage(cause),
      );
      setStatus("");
    } finally {
      setBusy(false);
    }
  }
  async function upload(value?: File) {
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      const imported = await importFile(value, setStatus);
      if (imported.text.length > 16000)
        throw new Error(
          "Choose a shorter brief of up to 16,000 characters, or paste the relevant section.",
        );
      setBrief(imported.text);
      setStatus("Brief imported. Review it before generating a plan.");
      track("task_brief_imported", {
        format: imported.format,
        characters: imported.text.length,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The brief could not be read.",
      );
      setStatus("");
      track("task_action_failed", { action: "import", code: "invalid" });
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }
  const disabled = busy || reviewing || !ready;
  return (
    <section
      className="panel p-6 sm:p-7"
      aria-labelledby="brief-heading"
      aria-busy={busy}
    >
      <h2
        id="brief-heading"
        className="flex items-center gap-2 text-xl font-bold"
      >
        <Icon name="file" className="text-primary" />
        {allowed ? "Assignment brief" : "Create a checklist"}
      </h2>
      {allowed && (
        <>
          <label
            className="mt-5 block text-sm font-semibold"
            htmlFor="assignment-brief"
          >
            Paste assignment requirements
          </label>
          <textarea
            id="assignment-brief"
            className="field mt-2 min-h-60 resize-y leading-relaxed"
            maxLength={16000}
            value={brief}
            placeholder="What does your assignment ask you to do?"
            disabled={disabled}
            onChange={(event) => setBrief(event.target.value)}
          />
          <p className="mt-2 text-right text-xs text-muted-foreground">
            {brief.length.toLocaleString()} / 16,000 characters
          </p>
          <input
            ref={file}
            className="sr-only"
            tabIndex={-1}
            type="file"
            aria-label="Choose an assignment brief"
            accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
            disabled={disabled}
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          <Button
            variant="outline"
            className="mt-4 w-full border-dashed py-5"
            disabled={disabled}
            onClick={() => file.current?.click()}
          >
            <Icon name="upload" />
            Import .txt, .md or PDF
          </Button>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Text-based files up to 25 MB. Extracted brief: up to 16,000
            characters.
          </p>
          <Button
            className="mt-5 w-full"
            disabled={disabled}
            onClick={() => void generate()}
          >
            <Icon name="spark" />
            Break into steps
          </Button>
          {busy && abort.current && (
            <Button
              variant="ghost"
              className="mt-2"
              onClick={() => abort.current?.abort()}
            >
              Stop generation
            </Button>
          )}
        </>
      )}
      <Button
        variant={allowed ? "ghost" : "default"}
        className="mt-3 w-full"
        disabled={disabled}
        onClick={() => {
          onDraft(
            { title: "", steps: [{ text: "", estMinutes: 5 }] },
            "manual",
          );
          setError("");
        }}
      >
        {allowed ? "Create a plan manually" : "New checklist"}
      </Button>
      {reviewing && (
        <p className="mt-3 text-sm text-muted-foreground">
          Save or discard the current draft before starting another.
        </p>
      )}
      <p role="status" className="mt-3 text-sm text-secondary">
        {status}
      </p>
      <p role="alert" className="mt-2 text-sm text-destructive">
        {error}
      </p>
    </section>
  );
}
