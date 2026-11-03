"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DocumentSummary } from "@/lib/models";
import type { StudyTask } from "@/lib/tasks";
import type { StudyStatus } from "@/lib/study";
import type { QuizRequestSummary, PreparedReading } from "@/lib/study-quiz";
import { studyRequest } from "@/lib/study-client";
import { track, flushTelemetry, setTelemetrySession } from "@/lib/telemetry";
import { useStudy } from "@/components/study/study-provider";
import { ConsentPanel } from "@/components/study/consent-panel";
import { TlxForm } from "@/components/study/tlx-form";
import { ParticipantQuiz } from "@/components/study/participant-quiz";
import { Button } from "@/components/ui/button";

export function ParticipantStudy({
  documents,
  tasks,
}: {
  documents: DocumentSummary[];
  tasks: StudyTask[];
}) {
  const study = useStudy();
  const { status, adopt } = study;
  const [docId, setDocId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [quizzes, setQuizzes] = useState<QuizRequestSummary[]>([]);
  const [preparedReadings, setPreparedReadings] = useState<PreparedReading[]>(
    [],
  );
  const [preparedId, setPreparedId] = useState("");
  const [addedDocuments, setAddedDocuments] = useState<DocumentSummary[]>([]);
  const readingOptions = [
    ...documents,
    ...addedDocuments.filter(
      (item) => !documents.some((document) => document.id === item.id),
    ),
  ];
  const [sharing, setSharing] = useState(false);
  const [withdrawConfirm, setWithdrawConfirm] = useState(false);
  const [rejoining, setRejoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const stage = status.enrollment?.withdrawnAt
    ? rejoining
      ? `rejoin-consent-${status.config.version}`
      : "withdrawn"
    : !status.enrollment
      ? `consent-${status.config.version}`
      : status.session?.status === "assessment"
        ? `assessment-${!!status.session.tlx}-${status.session.quizScore !== null || status.session.quizSkipped}`
        : (status.session?.status ?? "ready");
  const previousStage = useRef(stage);
  useEffect(() => {
    if (status.enrollment?.withdrawnAt) {
      setDocId("");
      setTaskId("");
      setSharing(false);
      setWithdrawConfirm(false);
      setQuizzes([]);
      setPreparedReadings([]);
      setPreparedId("");
    } else setRejoining(false);
  }, [status.enrollment?.withdrawnAt]);
  useEffect(() => {
    if (previousStage.current !== stage) {
      // A submitted form can unmount its focused button. Restore a meaningful
      // location, but do not move someone who is reading elsewhere during a poll.
      const focused = document.activeElement;
      if (!focused || focused === document.body) {
        const heading =
          root.current?.querySelector<HTMLElement>(
            "#tlx-heading, #quiz-heading",
          ) ?? root.current?.querySelector<HTMLElement>("h2");
        heading?.focus();
      }
    }
    previousStage.current = stage;
  }, [stage]);
  const previousSession = useRef(status.session?.id ?? null);
  useEffect(() => {
    if (previousSession.current && !status.session)
      setNotice("Your study session and assessment have been saved.");
    previousSession.current = status.session?.id ?? null;
  }, [status.session]);
  useEffect(() => {
    if (!status.enrollment || status.enrollment.withdrawnAt) return;
    let mounted = true;
    const load = () => {
      void studyRequest<{ quizzes: QuizRequestSummary[] }>("/api/study/quizzes")
        .then((result) => {
          if (mounted) setQuizzes(result.quizzes);
        })
        .catch(() => {
          if (mounted)
            setError(
              "Quiz review status could not load. Check your connection.",
            );
        });
      if (
        status.enrollment!.expiresAt > Date.now() &&
        status.enrollment!.consentVersion === status.config.version
      )
        void studyRequest<{ readings: PreparedReading[] }>(
          "/api/study/readings",
        )
          .then((result) => {
            if (mounted) setPreparedReadings(result.readings);
          })
          .catch(() => {
            if (mounted)
              setError(
                "Prepared readings could not load. Check your connection and refresh this page.",
              );
          });
      else if (mounted) setPreparedReadings([]);
    };
    load();
    const interval = setInterval(load, 10000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [status.enrollment, status.config.version]);
  async function selectPreparedReading() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await studyRequest<{
        document: DocumentSummary;
        quiz: QuizRequestSummary;
      }>("/api/study/readings", "POST", { readingId: preparedId });
      setAddedDocuments((previous) => [
        result.document,
        ...previous.filter((item) => item.id !== result.document.id),
      ]);
      setQuizzes((previous) => [
        result.quiz,
        ...previous.filter((item) => item.id !== result.quiz.id),
      ]);
      setDocId(result.document.id);
      setSharing(false);
      setNotice(
        "Prepared reading selected. Its quiz is already approved; you can start your study session.",
      );
      track("study_reading_selected", { readingId: preparedId });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The prepared reading could not be selected.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function requestQuiz() {
    setBusy(true);
    setError("");
    try {
      const result = await studyRequest<{ quiz: QuizRequestSummary }>(
        "/api/study/quizzes",
        "POST",
        { docId, sharing },
      );
      setQuizzes((previous) => [
        result.quiz,
        ...previous.filter((quiz) => quiz.id !== result.quiz.id),
      ]);
      track("study_quiz_changed", {
        action: "request",
        quizId: result.quiz.id,
      });
      setNotice(
        result.quiz.status === "approved"
          ? "This reading matches a researcher-approved quiz. You can start your study session."
          : "Reading excerpt submitted. Wait for the researcher to review your quiz.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The quiz request could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    setBusy(true);
    setError("");
    try {
      const result = await studyRequest<StudyStatus>(
        "/api/study/sessions",
        "POST",
        {
          action: "start",
          selection: { docId: docId || null, taskId: taskId || null },
        },
      );
      adopt(result);
      track("study_session_changed", { action: "start" });
      setNotice(
        "Study session started. Open your selected reading or task below.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The session could not start.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    if (!status.session) return;
    setBusy(true);
    setError("");
    study.stopObservation();
    track("study_session_changed", { action: "finish" });
    try {
      const flushed = await flushTelemetry();
      adopt(
        await studyRequest<StudyStatus>("/api/study/sessions", "POST", {
          action: "finish",
          sessionId: status.session.id,
        }),
      );
      setNotice(
        flushed
          ? "Session finished. Please answer the post-session questions."
          : "Session finished. Some offline activity events may be missing; your assessment can still be saved.",
      );
    } catch (cause) {
      study.restartObservation();
      setError(
        cause instanceof Error
          ? cause.message
          : "The session could not finish.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function withdraw() {
    setBusy(true);
    setError("");
    try {
      const result = await studyRequest<StudyStatus>(
        "/api/study/consent",
        "DELETE",
        { confirm: "withdraw" },
      );
      setTelemetrySession(null);
      adopt(result);
      setNotice("You have withdrawn. Future study collection has stopped.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Withdrawal could not be saved. Retry or contact the researcher.",
      );
    } finally {
      setBusy(false);
    }
  }
  const enrollment = status.enrollment;
  const session = status.session;
  if (enrollment?.withdrawnAt)
    return (
      <div ref={root}>
        {rejoining ? (
          <ConsentPanel
            key={status.config.version}
            rejoin
            onCancel={() => setRejoining(false)}
          />
        ) : (
          <section className="panel max-w-3xl p-6">
            <h2 tabIndex={-1} className="text-xl font-bold">
              You have withdrawn from the study
            </h2>
            <p className="mt-3 leading-relaxed">
              No further study data will be collected. Your personal documents,
              tasks and reading preferences remain available.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              {status.config.researcherContact}
            </p>
            <p className="mt-3 text-sm leading-relaxed">
              You can choose to take part again using this account by reviewing
              the current study information and giving fresh consent.
            </p>
            {!status.config.enrollmentOpen && (
              <p role="status" className="mt-3 text-sm">
                Enrollment is closed. You can rejoin when the researcher opens
                it again.
              </p>
            )}
            <Button
              className="mt-4"
              disabled={!status.config.enrollmentOpen}
              onClick={() => setRejoining(true)}
            >
              Rejoin study
            </Button>
          </section>
        )}
      </div>
    );
  return (
    <div ref={root} className="space-y-6">
      <p role="status" className="text-sm text-secondary">
        {notice}
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive p-4 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {!enrollment ||
      (enrollment.consentVersion !== status.config.version && !session) ? (
        <ConsentPanel key={status.config.version} />
      ) : (
        <>
          <section
            className="panel p-6 sm:p-8"
            aria-labelledby="participation-heading"
          >
            <h2
              id="participation-heading"
              tabIndex={-1}
              className="text-xl font-bold"
            >
              Your study participation
            </h2>
            <p className="mt-3 break-all text-sm">
              <span className="font-semibold">Participant ID:</span>{" "}
              {status.participantId}
            </p>
            <p className="mt-2 text-sm">
              Assigned version:{" "}
              <strong>
                {enrollment.assignedCondition ??
                  "Waiting for researcher assignment"}
              </strong>
            </p>
            {status.receipt && (
              <details className="mt-4 rounded-md border p-4">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                  Your consented study information · version{" "}
                  {status.receipt.version}
                </summary>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">
                  {status.receipt.consentText}
                </p>
                <p className="mt-3 text-sm">
                  {status.receipt.researcherContact}
                </p>
              </details>
            )}
            {!session ? (
              <>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  Choose a prepared study reading or your own reading and/or
                  task. Reading sessions need a reviewed quiz first. The quiz
                  covers the beginning of the selected document, up to 20,000
                  characters. Research collection starts only when you choose
                  Start study session.
                </p>
                <fieldset
                  disabled={busy || !enrollment.assignedCondition}
                  className="mt-5 space-y-4"
                >
                  {preparedReadings.length > 0 && (
                    <div className="rounded-md border p-4">
                      <label className="block text-sm font-semibold">
                        Prepared study reading
                        <select
                          className="field mt-2 font-normal"
                          value={preparedId}
                          onChange={(event) =>
                            setPreparedId(event.target.value)
                          }
                        >
                          <option value="">
                            Choose a researcher-provided reading
                          </option>
                          {preparedReadings.map((reading) => (
                            <option key={reading.id} value={reading.id}>
                              {reading.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="mt-2 text-sm text-muted-foreground">
                        The researcher has approved the reading and quiz. Use
                        this option to add a copy to your documents and select
                        it for the session.
                      </p>
                      <Button
                        className="mt-3"
                        variant="outline"
                        disabled={!preparedId}
                        onClick={() => void selectPreparedReading()}
                      >
                        Use prepared reading
                      </Button>
                    </div>
                  )}
                  <label className="block text-sm font-semibold">
                    Study reading
                    <select
                      className="field mt-2"
                      value={docId}
                      onChange={(event) => {
                        setDocId(event.target.value);
                        setSharing(false);
                      }}
                    >
                      <option value="">No reading selected</option>
                      {readingOptions.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {docId && (
                    <div className="rounded-md border p-4 text-sm">
                      <p>
                        Quiz review:{" "}
                        <strong>
                          {quizzes.find((quiz) => quiz.documentId === docId)
                            ?.status ?? "Not requested"}
                        </strong>
                      </p>
                      {!quizzes.some(
                        (quiz) =>
                          quiz.documentId === docId &&
                          quiz.status === "approved",
                      ) && (
                        <>
                          <label className="mt-3 flex min-h-11 items-start gap-3 py-2">
                            <input
                              type="checkbox"
                              checked={sharing}
                              onChange={(event) =>
                                setSharing(event.target.checked)
                              }
                              className="mt-1 h-5 w-5 shrink-0 accent-primary"
                            />
                            Share the first up to 20,000 characters of this
                            reading for researcher review and AI quiz drafting.
                            I have removed sensitive or personal information.
                          </label>
                          <Button
                            variant="outline"
                            disabled={
                              !sharing ||
                              quizzes.some(
                                (quiz) =>
                                  quiz.documentId === docId &&
                                  ["requested", "draft", "generating"].includes(
                                    quiz.status,
                                  ),
                              )
                            }
                            onClick={() => void requestQuiz()}
                          >
                            Share excerpt and request quiz
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  <label className="block text-sm font-semibold">
                    Study task
                    <select
                      className="field mt-2"
                      value={taskId}
                      onChange={(event) => setTaskId(event.target.value)}
                    >
                      <option value="">No task selected</option>
                      {tasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    disabled={
                      (!docId && !taskId) ||
                      (!!docId &&
                        !quizzes.some(
                          (quiz) =>
                            quiz.documentId === docId &&
                            quiz.status === "approved",
                        ))
                    }
                    onClick={() => void start()}
                  >
                    Start study session
                  </Button>
                </fieldset>
              </>
            ) : session.status === "active" ? (
              <div className="mt-5 space-y-4">
                <p className="font-semibold">Study session running</p>
                <div className="flex flex-wrap gap-4">
                  {session.docId && (
                    <Link
                      className="inline-flex min-h-11 items-center font-semibold text-primary"
                      href={`/read/${session.docId}`}
                    >
                      Open study reading
                    </Link>
                  )}
                  {session.taskId && (
                    <Link
                      className="inline-flex min-h-11 items-center font-semibold text-primary"
                      href={`/tasks/${session.taskId}`}
                    >
                      Open study task
                    </Link>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  Finish when you are ready. This stops the reading/task
                  measurement interval and opens the workload form and quiz.
                </p>
                <Button disabled={busy} onClick={() => void finish()}>
                  Finish session and assess
                </Button>
              </div>
            ) : (
              <p className="mt-4 text-sm">
                Your work interval is finished. Complete the assessment below.
              </p>
            )}
          </section>
          {session?.status === "assessment" && (
            <>
              {!session.tlx ? (
                <TlxForm key={`tlx-${session.id}`} sessionId={session.id} />
              ) : (
                <p role="status" className="rounded-md border p-4 text-sm">
                  Workload ratings saved.
                </p>
              )}
              {session.quizId &&
                session.quizScore === null &&
                !session.quizSkipped && (
                  <ParticipantQuiz
                    key={`quiz-${session.id}`}
                    sessionId={session.id}
                  />
                )}
            </>
          )}
        </>
      )}
      {enrollment && (
        <section
          className="panel max-w-3xl p-6"
          aria-labelledby="withdraw-heading"
        >
          <h2 id="withdraw-heading" className="text-lg font-bold">
            Leave the study
          </h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {status.receipt?.withdrawalPolicy ?? status.config.withdrawalPolicy}
          </p>
          <label className="mt-3 flex min-h-11 items-start gap-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={withdrawConfirm}
              onChange={(event) => setWithdrawConfirm(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
            />
            I want to withdraw from this study.
          </label>
          <Button
            variant="outline"
            disabled={!withdrawConfirm || busy}
            onClick={() => void withdraw()}
          >
            Withdraw from study
          </Button>
        </section>
      )}
    </div>
  );
}
