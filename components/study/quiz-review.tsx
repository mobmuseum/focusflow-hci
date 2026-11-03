"use client";
import { useEffect, useState } from "react";
import { studyRequest } from "@/lib/study-client";
import {
  studyQuizSchema,
  type StudyQuiz,
  type QuizLibraryItem,
  type SharedQuizReview,
  blankStudyQuiz,
  quizLibraryImportSchema,
  normalizedQuizSource,
  reanchorQuiz,
} from "@/lib/study-quiz";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { ReadingUpload } from "@/components/study/reading-upload";
type Review = Omit<SharedQuizReview, "title" | "status" | "contentLocked"> & {
  participantId?: string;
  title?: string;
  status: string;
  contentLocked?: boolean;
};
export function QuizReview({
  quizId,
  onSaved,
  libraryRevision,
  onLibraryChanged,
  shared = false,
}: {
  quizId: string;
  onSaved: () => void;
  libraryRevision: number;
  onLibraryChanged: () => void;
  shared?: boolean;
}) {
  const [quiz, setQuiz] = useState<Review | null>(null);
  const [content, setContent] = useState<StudyQuiz>(blankStudyQuiz);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [library, setLibrary] = useState<QuizLibraryItem[]>([]);
  const [selected, setSelected] = useState("");
  const [libraryTitle, setLibraryTitle] = useState("");
  const [reusable, setReusable] = useState(false);
  const basePath = shared
    ? `/api/study/researcher/quiz-library/${quizId}`
    : `/api/study/researcher/quizzes/${quizId}`;
  useEffect(() => {
    let mounted = true;
    setSelected("");
    void studyRequest<{ quizzes: QuizLibraryItem[] }>(
      "/api/study/researcher/quiz-library",
    )
      .then((result) => {
        if (mounted) setLibrary(result.quizzes);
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
  }, [libraryRevision]);
  async function reuseQuiz() {
    if (!quiz || !selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let result: { quiz: Review };
      if (shared) {
        const template = await studyRequest<{ quiz: Review }>(
          `/api/study/researcher/quiz-library/${selected}`,
        );
        result = await studyRequest<{ quiz: Review }>(basePath, "PATCH", {
          action: "save",
          version: quiz.version,
          content: template.quiz.content,
        });
      } else
        result = await studyRequest<{ quiz: Review }>(
          `${basePath}/reuse`,
          "POST",
          { templateId: selected, version: quiz.version },
        );
      setQuiz(result.quiz);
      setContent(result.quiz.content ?? blankStudyQuiz());
      setConfirmed(false);
      setNotice(
        shared
          ? "Saved questions loaded. Review and approve this shared reading and quiz."
          : "Saved quiz loaded as a draft. Review the questions and evidence, then approve for this participant.",
      );
      track("study_quiz_changed", { action: "reuse", quizId });
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The saved quiz could not load.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveToLibrary() {
    if (!quiz || !reusable) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await studyRequest("/api/study/researcher/quiz-library", "POST", {
        action: "save",
        quizId,
        version: quiz.version,
        title: libraryTitle,
        reusable: true,
      });
      setReusable(false);
      setLibraryTitle("");
      setNotice("Approved quiz saved to the shared library.");
      track("study_researcher_action", { action: "save_quiz_library" });
      onLibraryChanged();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The quiz could not be saved to the library.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let mounted = true;
    setQuiz(null);
    setContent(blankStudyQuiz());
    setNotice("");
    setConfirmed(false);
    void studyRequest<{ quiz: Review }>(basePath)
      .then((result) => {
        if (mounted) {
          setQuiz(result.quiz);
          setContent(result.quiz.content ?? blankStudyQuiz());
        }
      })
      .catch((cause: unknown) => {
        if (mounted)
          setError(
            cause instanceof Error ? cause.message : "Review could not load.",
          );
      });
    return () => {
      mounted = false;
    };
  }, [basePath, reload]);
  async function generate() {
    if (!quiz) return;
    setBusy(true);
    setGenerating(true);
    setError("");
    setNotice("Generating a quiz draft…");
    setConfirmed(false);
    try {
      const result = await studyRequest<{ quiz: Review }>(
        `${basePath}/generate`,
        "POST",
        { version: quiz.version },
      );
      setQuiz(result.quiz);
      setContent(result.quiz.content ?? blankStudyQuiz());
      setConfirmed(false);
      setNotice(
        "AI draft ready. Review every question, answer and source quote before approving.",
      );
      track("study_quiz_changed", { action: "generate", quizId });
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Generation failed. You can still write questions manually.",
      );
      setReload((value) => value + 1);
    } finally {
      setBusy(false);
      setGenerating(false);
    }
  }
  async function save(action: "save" | "approve" | "reject") {
    if (!quiz) return;
    setBusy(true);
    setError("");
    try {
      if (action !== "reject" && !studyQuizSchema.safeParse(content).success)
        throw new Error(
          "Complete five distinct questions with four different options, an explanation and exact source quote each.",
        );
      const result = await studyRequest<{ quiz: Review }>(basePath, "PATCH", {
        action,
        version: quiz.version,
        ...(action === "reject" ? {} : { content }),
        reviewed: confirmed,
      });
      setQuiz(result.quiz);
      setNotice(
        action === "approve"
          ? shared
            ? "Reading and quiz approved. Participants can select this prepared reading and start immediately."
            : "Quiz approved and frozen for assessment."
          : action === "reject"
            ? "Request rejected."
            : "Draft saved.",
      );
      track("study_quiz_changed", { action, quizId });
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The review could not save.",
      );
    } finally {
      setBusy(false);
    }
  }
  function update(
    index: number,
    value: Partial<StudyQuiz["questions"][number]>,
  ) {
    setContent((previous) => ({
      questions: previous.questions.map((question, item) =>
        item === index ? { ...question, ...value } : question,
      ),
    }));
    setConfirmed(false);
    setNotice("");
  }
  const frozen = quiz?.status === "approved" || quiz?.status === "generating";
  const feedback = (
    <>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="mt-3 text-sm text-secondary">
        {notice}
      </p>
    </>
  );
  return (
    <section
      className="panel p-6 sm:p-8"
      aria-labelledby={shared ? "shared-review-heading" : "review-heading"}
    >
      <h2
        id={shared ? "shared-review-heading" : "review-heading"}
        className="text-xl font-bold"
      >
        {shared
          ? "Review shared reading and quiz"
          : "Review comprehension quiz"}
      </h2>
      {quiz ? (
        <>
          <p className="mt-3 break-all text-xs text-muted-foreground">
            {shared ? quiz.title : `Participant ${quiz.participantId}`} ·{" "}
            {quiz.status} · version {quiz.version}
          </p>
          <details className="mt-4 rounded-md border p-4" open>
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
              Submitted reading excerpt
            </summary>
            <div
              tabIndex={0}
              role="region"
              aria-label="Shared reading excerpt"
              className="mt-3 max-h-80 overflow-y-auto whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere]"
            >
              {quiz.source ??
                "Upload the matching reading below to review and approve this saved quiz."}
            </div>
          </details>
          {shared && !quiz.source && (
            <ReadingUpload
              target={{ id: quizId, version: quiz.version }}
              initialTitle={quiz.title}
              onUploaded={() => {
                setReload((value) => value + 1);
                onSaved();
              }}
            />
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            AI-generated questions are drafts. Check the source, wording,
            correct answer and all distractors. Manual questions are also
            supported. Approved quizzes are frozen so participant answers stay
            comparable.
          </p>
          {shared && quiz.contentLocked && (
            <p className="mt-4 text-sm text-muted-foreground">
              These questions have already been shared and are fixed. You can
              attach the matching reading and approve them. Create a new library
              entry to change the question set.
            </p>
          )}
          {!frozen && quiz.source && !(shared && quiz.contentLocked) && (
            <div className="mt-4 rounded-md border p-4">
              <label className="block text-sm font-semibold">
                Saved quiz for this reading
                <select
                  className="field mt-2 font-normal"
                  disabled={busy}
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Choose a saved quiz</option>
                  {library
                    .filter(
                      (item) =>
                        item.sourceHash === quiz.reusableSourceHash &&
                        item.hasQuiz &&
                        (!shared || item.id !== quizId),
                    )
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                </select>
              </label>
              <p className="mt-2 text-sm text-muted-foreground">
                Only quizzes for this complete passage are shown. Loading
                replaces the current draft. You can also write the questions
                below.
              </p>
              <Button
                className="mt-3"
                variant="outline"
                disabled={busy || !selected}
                onClick={() => void reuseQuiz()}
              >
                Load saved quiz
              </Button>
            </div>
          )}
          <Button
            variant="outline"
            className="mt-4"
            disabled={
              busy || frozen || !quiz.source || (shared && quiz.contentLocked)
            }
            aria-busy={generating}
            onClick={() => void generate()}
          >
            {generating ? "Generating quiz draft…" : "Generate AI quiz draft"}
          </Button>
          {shared && !frozen && quiz.source && !quiz.contentLocked && (
            <label className="mt-4 block text-sm font-semibold">
              Import questions JSON
              <input
                type="file"
                accept=".json,application/json"
                disabled={busy}
                className="field mt-2"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const input = event.target;
                  setError("");
                  setNotice("");
                  setConfirmed(false);
                  try {
                    if (file.size > 150000)
                      throw new Error(
                        "Choose a quiz JSON file smaller than 150 KB.",
                      );
                    const imported = quizLibraryImportSchema.parse(
                      JSON.parse(await file.text()),
                    );
                    if (
                      normalizedQuizSource(imported.source) !==
                      normalizedQuizSource(quiz.source!)
                    )
                      throw new Error(
                        "The imported quiz must use this same complete reading.",
                      );
                    setContent(reanchorQuiz(imported.content, quiz.source!));
                    track("study_researcher_action", {
                      action: "import_quiz_questions",
                    });
                    setNotice(
                      "Questions imported. Review every answer and source quote, then approve the shared quiz.",
                    );
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "The questions could not be imported.",
                    );
                  } finally {
                    input.value = "";
                  }
                }}
              />
            </label>
          )}
          {feedback}
          <fieldset
            disabled={busy || frozen || !quiz.source}
            className="mt-6 space-y-6"
          >
            {content.questions.map((question, index) => (
              <fieldset
                key={index}
                disabled={shared && quiz.contentLocked}
                className="rounded-md border p-4"
              >
                <legend className="px-2 font-semibold">
                  Question {index + 1}
                </legend>
                <label className="block text-sm font-semibold">
                  Question {index + 1} wording
                  <textarea
                    className="field mt-2 min-h-20 font-normal"
                    maxLength={500}
                    value={question.prompt}
                    onChange={(event) =>
                      update(index, { prompt: event.target.value })
                    }
                  />
                </label>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {question.options.map((option, optionIndex) => (
                    <label key={optionIndex} className="block text-sm">
                      Question {index + 1} option {optionIndex + 1}
                      <input
                        className="field mt-2"
                        maxLength={200}
                        value={option}
                        onChange={(event) =>
                          update(index, {
                            options: question.options.map((value, item) =>
                              item === optionIndex ? event.target.value : value,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <label className="mt-3 block text-sm">
                  Question {index + 1} correct option
                  <select
                    className="field mt-2"
                    value={question.answer}
                    onChange={(event) =>
                      update(index, { answer: Number(event.target.value) })
                    }
                  >
                    {[0, 1, 2, 3].map((value) => (
                      <option key={value} value={value}>
                        Option {value + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-3 block text-sm">
                  Question {index + 1} explanation
                  <textarea
                    className="field mt-2 font-normal"
                    maxLength={500}
                    value={question.explanation}
                    onChange={(event) =>
                      update(index, { explanation: event.target.value })
                    }
                  />
                </label>
                <label className="mt-3 block text-sm">
                  Question {index + 1} exact source quote
                  <textarea
                    className="field mt-2 font-normal"
                    maxLength={350}
                    value={question.sourceQuote}
                    onChange={(event) =>
                      update(index, { sourceQuote: event.target.value })
                    }
                  />
                </label>
              </fieldset>
            ))}
            <label className="flex min-h-11 items-start gap-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-1 h-5 w-5 shrink-0 accent-primary"
              />
              I checked every question, correct answer, distractor and source
              quote against this excerpt.
            </label>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" onClick={() => void save("save")}>
                Save quiz draft
              </Button>
              <Button
                disabled={!confirmed}
                onClick={() => void save("approve")}
              >
                Approve reviewed quiz
              </Button>
              {!shared && (
                <Button variant="ghost" onClick={() => void save("reject")}>
                  Reject quiz request
                </Button>
              )}
            </div>
          </fieldset>
          {quiz.status === "approved" && !shared && (
            <div className="mt-6 rounded-md border p-4">
              <h3 className="font-semibold">Reuse this approved quiz</h3>
              <label className="mt-3 block text-sm">
                Saved quiz name
                <input
                  className="field mt-2"
                  maxLength={120}
                  value={libraryTitle}
                  disabled={busy}
                  onChange={(event) => setLibraryTitle(event.target.value)}
                />
              </label>
              <label className="mt-3 flex min-h-11 items-start gap-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={reusable}
                  disabled={busy}
                  onChange={(event) => setReusable(event.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 accent-primary"
                />
                I have permission to reuse this reading and quiz as shared study
                material. They contain no private participant information.
              </label>
              <Button
                className="mt-3"
                disabled={busy || !libraryTitle.trim() || !reusable}
                onClick={() => void saveToLibrary()}
              >
                Save to quiz library
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          {!error && (
            <p className="mt-3" role="status">
              Loading quiz review…
            </p>
          )}
          {feedback}
        </>
      )}
      {quiz?.status === "generating" && (
        <div className="mt-4 rounded-md border p-4 text-sm">
          <p>
            {shared
              ? "A draft is being generated. Cancel an interrupted generation before trying again or writing questions manually."
              : "A draft is being generated. If the request was interrupted, reject the pending request before retrying or writing questions manually."}
          </p>
          <Button
            className="mt-3"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (!shared) {
                void save("reject");
                return;
              }
              setBusy(true);
              setError("");
              void studyRequest<{ quiz: Review }>(basePath, "PATCH", {
                action: "cancel_generation",
                version: quiz!.version,
              })
                .then((result) => {
                  setQuiz(result.quiz);
                  setNotice(
                    "Pending generation cancelled. You can edit the quiz or try again.",
                  );
                  track("study_quiz_changed", { action: "reject", quizId });
                  onSaved();
                })
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Generation could not be cancelled.",
                  ),
                )
                .finally(() => setBusy(false));
            }}
          >
            {shared ? "Cancel pending generation" : "Reject pending generation"}
          </Button>
        </div>
      )}
      <Button
        variant="ghost"
        className="mt-3"
        disabled={busy}
        onClick={() => {
          setError("");
          setReload((value) => value + 1);
        }}
      >
        Reload quiz review
      </Button>
    </section>
  );
}
