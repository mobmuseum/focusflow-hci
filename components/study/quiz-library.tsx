"use client";
import { useEffect, useRef, useState } from "react";
import {
  quizLibraryImportSchema,
  type QuizLibraryItem,
} from "@/lib/study-quiz";
import { studyRequest } from "@/lib/study-client";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ReadingUpload } from "@/components/study/reading-upload";
import { QuizReview } from "@/components/study/quiz-review";

export function QuizLibrary({
  revision,
  onChanged,
  selectedId,
  onSelect,
}: {
  revision: number;
  onChanged: () => void;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [items, setItems] = useState<QuizLibraryItem[]>([]);
  const [input, setInput] = useState("");
  const [reusable, setReusable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const deleteButtons = useRef(new Map<string, HTMLButtonElement>());
  const parsed = quizLibraryImportSchema.safeParse(
    (() => {
      try {
        return JSON.parse(input) as unknown;
      } catch {
        return null;
      }
    })(),
  );
  useEffect(() => {
    if (deleting) confirmButton.current?.focus();
  }, [deleting]);
  useEffect(() => {
    let mounted = true;
    void studyRequest<{ quizzes: QuizLibraryItem[] }>(
      "/api/study/researcher/quiz-library",
    )
      .then((result) => {
        if (mounted) {
          setItems(result.quizzes);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (mounted)
          setError(
            cause instanceof Error
              ? cause.message
              : "The quiz library could not load.",
          );
      });
    return () => {
      mounted = false;
    };
  }, [revision]);
  async function importQuiz() {
    if (!parsed.success || !reusable) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await studyRequest("/api/study/researcher/quiz-library", "POST", {
        action: "import",
        reusable: true,
        quiz: parsed.data,
      });
      setInput("");
      setReusable(false);
      setNotice(
        "Quiz saved to the shared library. Load it into a matching reading request to review and approve.",
      );
      track("study_researcher_action", { action: "import_quiz_library" });
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The quiz could not be imported.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function deleteQuiz(id: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await studyRequest("/api/study/researcher/quiz-library", "DELETE", {
        id,
      });
      setItems((previous) => previous.filter((item) => item.id !== id));
      setDeleting("");
      if (selectedId === id) onSelect("");
      heading.current?.focus();
      setNotice(
        "Saved quiz deleted. Existing participant copies and scores are preserved.",
      );
      track("study_researcher_action", { action: "delete_quiz_library" });
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The saved quiz could not be deleted.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="panel p-6" aria-labelledby="quiz-library-heading">
        <h2
          id="quiz-library-heading"
          ref={heading}
          tabIndex={-1}
          className="text-xl font-bold"
        >
          Saved quiz library
        </h2>
        <p className="mt-3 text-sm text-muted-foreground">
          All researchers can reuse these study materials in either condition.
          Upload a reading or import quiz JSON, then review and approve it here.
          Participants can choose approved readings without another review.
          Approval freezes the reading and questions. Create a new entry for
          changes.
        </p>
        <details className="mt-5 rounded-md border p-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Upload a reading
          </summary>
          <ReadingUpload
            onUploaded={(quiz) => {
              onSelect(quiz.id);
              onChanged();
            }}
          />
        </details>
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4"
            >
              <div className="min-w-0">
                <span className="break-words font-semibold">{item.title}</span>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.status} ·{" "}
                  {item.hasReading
                    ? "Reading attached"
                    : "Upload a matching reading to approve"}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={busy}
                aria-label={`Review saved reading and quiz ${item.title}`}
                onClick={() => onSelect(item.id)}
              >
                Review reading and quiz
              </Button>
              {deleting === item.id ? (
                <div className="space-y-2">
                  <p className="text-sm">
                    Delete this saved quiz? Participant copies and scores stay
                    available.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      ref={confirmButton}
                      variant="outline"
                      disabled={busy}
                      onClick={() => void deleteQuiz(item.id)}
                    >
                      Delete saved quiz
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setDeleting("");
                        requestAnimationFrame(() =>
                          deleteButtons.current.get(item.id)?.focus(),
                        );
                      }}
                    >
                      Cancel quiz deletion
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  ref={(node) => {
                    if (node) deleteButtons.current.set(item.id, node);
                    else deleteButtons.current.delete(item.id);
                  }}
                  variant="ghost"
                  className="h-11 w-11 shrink-0 p-0 text-destructive"
                  aria-label={`Delete saved quiz ${item.title}`}
                  disabled={busy}
                  onClick={() => setDeleting(item.id)}
                >
                  <Icon name="trash" className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {!items.length && (
          <p className="mt-4 text-sm text-muted-foreground">
            No saved quizzes yet.
          </p>
        )}
        <details className="mt-5 rounded-md border p-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Import a quiz
          </summary>
          <p className="mt-3 text-sm text-muted-foreground">
            JSON contains a title, the complete source passage, and content with
            five questions. Each question needs four options, an answer index
            (0–3), an explanation and an exact sourceQuote. The reading is
            retained as shared study material so you can review and approve it
            directly.
          </p>
          <label className="mt-4 block text-sm font-semibold">
            Quiz JSON file
            <input
              type="file"
              accept=".json,application/json"
              className="field mt-2"
              disabled={busy}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setError("");
                setReusable(false);
                if (file.size > 150000) {
                  setInput("");
                  setError("Choose a quiz JSON file smaller than 150 KB.");
                  return;
                }
                try {
                  setInput(await file.text());
                } catch {
                  setError("The file could not be read. Try pasting its JSON.");
                }
                event.target.value = "";
              }}
            />
          </label>
          <label className="mt-4 block text-sm font-semibold">
            Quiz JSON
            <textarea
              className="field mt-2 min-h-40 font-mono text-xs font-normal"
              value={input}
              maxLength={150000}
              disabled={busy}
              onChange={(event) => {
                setInput(event.target.value);
                setReusable(false);
              }}
            />
          </label>
          {input && !parsed.success && (
            <p className="mt-3 text-sm" role="status">
              Provide valid quiz JSON with a title, source and five complete
              questions.
            </p>
          )}
          {parsed.success && (
            <details className="mt-4 rounded-md border p-4">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                Preview imported quiz: {parsed.data.title}
              </summary>
              <p className="mt-3 whitespace-pre-line text-sm">
                {parsed.data.source}
              </p>
              <ol className="mt-4 list-decimal space-y-4 pl-6">
                {parsed.data.content.questions.map((question, index) => (
                  <li key={index}>
                    <p className="font-semibold">{question.prompt}</p>
                    <ol className="mt-2 list-[upper-alpha] pl-6">
                      {question.options.map((option, item) => (
                        <li key={item}>
                          {option}
                          {item === question.answer ? " (correct)" : ""}
                        </li>
                      ))}
                    </ol>
                    <p className="mt-2 text-sm">{question.explanation}</p>
                    <p className="mt-2 text-sm">
                      Evidence: {question.sourceQuote}
                    </p>
                  </li>
                ))}
              </ol>
            </details>
          )}
          <label className="mt-4 flex min-h-11 items-start gap-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={reusable}
              disabled={busy || !parsed.success}
              onChange={(event) => setReusable(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
            />
            I have permission to reuse this reading and quiz as shared study
            material. They contain no private participant information.
          </label>
          <Button
            className="mt-3"
            disabled={busy || !parsed.success || !reusable}
            onClick={() => void importQuiz()}
          >
            Import into quiz library
          </Button>
        </details>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="mt-3 text-sm text-secondary">
          {notice}
        </p>
        <Button
          variant="ghost"
          className="mt-3"
          disabled={busy}
          onClick={onChanged}
        >
          Refresh quiz library
        </Button>
      </section>
      {selectedId && (
        <QuizReview
          key={selectedId}
          quizId={selectedId}
          shared
          libraryRevision={revision}
          onLibraryChanged={onChanged}
          onSaved={onChanged}
        />
      )}
    </>
  );
}
