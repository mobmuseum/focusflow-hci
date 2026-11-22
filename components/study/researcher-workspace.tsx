"use client";
import { useEffect, useRef, useState } from "react";
import type { StudyConfig } from "@/lib/study";
import type { Condition } from "@/lib/condition";
import { studyRequest, StudyRequestError } from "@/lib/study-client";
import { track } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { StudyConfigForm } from "@/components/study/study-config-form";
import { QuizReview } from "@/components/study/quiz-review";
import { QuizLibrary } from "@/components/study/quiz-library";
import { UserImport } from "@/components/study/user-import";
type Dashboard = {
  config: StudyConfig;
  participants: {
    id: string;
    condition: Condition | null;
    consentVersion: number;
    withdrawnAt: string | null;
    expiresAt: number;
  }[];
  quizzes: {
    id: string;
    participantId: string;
    status: string;
    characters: number;
    version: number;
  }[];
  sessions: {
    id: string;
    participantId: string;
    condition: Condition;
    status: string;
    metrics: {
      rawTlx: number | null;
      events: number;
      focus: { activeMs: number; longestFocusMs: number; observations: number };
      completion: { completionRate: number | null };
    };
  }[];
};
export function ResearcherWorkspace() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [quizId, setQuizId] = useState("");
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [sharedQuizId, setSharedQuizId] = useState("");
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Record<string, Condition>>({});
  const [closingId, setClosingId] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [notice, setNotice] = useState("");
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const deleteConfirmation = useRef<HTMLButtonElement>(null);
  const deleteButtons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (deletingId) deleteConfirmation.current?.focus();
  }, [deletingId]);
  function cancelDeletion(sessionId: string) {
    setDeletingId("");
    requestAnimationFrame(() => deleteButtons.current.get(sessionId)?.focus());
  }
  async function deleteSession(sessionId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await studyRequest("/api/study/researcher/sessions", "DELETE", {
        sessionId,
      });
      setData((previous) =>
        previous
          ? {
              ...previous,
              sessions: previous.sessions.filter(
                (session) => session.id !== sessionId,
              ),
            }
          : previous,
      );
      setDeletingId("");
      setNotice("Session and its measurements deleted.");
      resultsHeading.current?.focus();
      setReload((value) => value + 1);
      track("study_researcher_action", { action: "delete_session" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The session could not be deleted.",
      );
    } finally {
      setBusy(false);
      requestAnimationFrame(() => deleteConfirmation.current?.focus());
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        setReload((value) => value + 1);
    }, 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (data && quizId && !data.quizzes.some((quiz) => quiz.id === quizId))
      setQuizId("");
  }, [data, quizId]);
  async function closeSession(sessionId: string) {
    setBusy(true);
    setError("");
    try {
      await studyRequest("/api/study/researcher/sessions", "POST", {
        sessionId,
        action: "abandon",
      });
      setClosingId("");
      setReload((value) => value + 1);
      track("study_researcher_action", { action: "close_session" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The session could not be closed.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let mounted = true;
    void studyRequest<Dashboard>("/api/study/researcher")
      .then((result) => {
        if (mounted) {
          setData(result);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (
          mounted &&
          cause instanceof StudyRequestError &&
          (cause.status === 401 || cause.status === 403)
        ) {
          setData(null);
          setQuizId("");
        }
        if (mounted)
          setError(
            cause instanceof Error
              ? cause.message
              : "The researcher workspace could not load.",
          );
      });
    return () => {
      mounted = false;
    };
  }, [reload]);
  async function assign(participantId: string) {
    setBusy(true);
    setError("");
    try {
      await studyRequest("/api/study/assign", "POST", {
        participantId,
        condition: choices[participantId] ?? "focusflow",
      });
      track("study_researcher_action", { action: "assign" });
      setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Assignment failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Participants use their own uploads and one assigned version. The
          workspace shows participant IDs. Personal library access is limited to
          excerpts explicitly submitted for quiz review.
        </p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => setReload(reload + 1)}
        >
          Refresh study data
        </Button>
      </div>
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
      {data ? (
        <>
          <UserImport />
          <StudyConfigForm
            initial={data.config}
            onSaved={() => setReload((value) => value + 1)}
          />
          <section className="panel p-6" aria-labelledby="participants-heading">
            <h2 id="participants-heading" className="text-xl font-bold">
              Participants & conditions
            </h2>
            <p className="mt-3 text-sm text-muted-foreground">
              Assign each consenting participant once. This study does not
              switch participants between versions.
            </p>
            <ul className="mt-5 space-y-3">
              {data.participants.map((participant) => (
                <li
                  key={participant.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4"
                >
                  <div className="min-w-0">
                    <p className="break-all font-mono text-xs">
                      {participant.id}
                    </p>
                    <p className="mt-2 text-sm">
                      {participant.withdrawnAt
                        ? "Withdrawn"
                        : participant.expiresAt <= Date.now()
                          ? "Expired"
                          : (participant.condition ?? "Waiting for assignment")}
                    </p>
                  </div>
                  {!participant.condition &&
                    !participant.withdrawnAt &&
                    participant.expiresAt > Date.now() && (
                      <div className="flex flex-wrap gap-2">
                        <label className="text-sm">
                          <span className="sr-only">
                            Assign condition for {participant.id}
                          </span>
                          <select
                            className="field"
                            value={choices[participant.id] ?? "focusflow"}
                            disabled={busy}
                            onChange={(event) =>
                              setChoices({
                                ...choices,
                                [participant.id]: event.target
                                  .value as Condition,
                              })
                            }
                          >
                            <option value="focusflow">FocusFlow</option>
                            <option value="baseline">Baseline</option>
                          </select>
                        </label>
                        <Button
                          disabled={busy}
                          onClick={() => void assign(participant.id)}
                          aria-label={`Assign participant ${participant.id}`}
                        >
                          Assign version
                        </Button>
                      </div>
                    )}
                </li>
              ))}
            </ul>
            {!data.participants.length && (
              <p className="mt-4 text-sm text-muted-foreground">
                No participants have consented yet.
              </p>
            )}
          </section>
          <QuizLibrary
            revision={libraryRevision}
            onChanged={() => setLibraryRevision((value) => value + 1)}
            selectedId={sharedQuizId}
            onSelect={(id) => {
              setSharedQuizId(id);
              if (id) setQuizId("");
            }}
          />
          <section className="panel p-6" aria-labelledby="quiz-queue-heading">
            <h2 id="quiz-queue-heading" className="text-xl font-bold">
              Comprehension quiz review queue
            </h2>
            <ul className="mt-5 space-y-3">
              {data.quizzes.map((quiz) => (
                <li
                  key={quiz.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4"
                >
                  <div className="min-w-0">
                    <p className="break-all text-xs">
                      Participant {quiz.participantId}
                    </p>
                    <p className="mt-2 text-sm">
                      {quiz.status} · {quiz.characters.toLocaleString()} shared
                      characters
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    aria-label={`Review quiz ${quiz.id}`}
                    onClick={() => {
                      setSharedQuizId("");
                      setQuizId(quiz.id);
                    }}
                  >
                    Review quiz
                  </Button>
                </li>
              ))}
            </ul>
            {!data.quizzes.length && (
              <p className="mt-4 text-sm text-muted-foreground">
                Participants can submit a reading excerpt from the Study page.
              </p>
            )}
          </section>
          {quizId && (
            <QuizReview
              key={quizId}
              quizId={quizId}
              libraryRevision={libraryRevision}
              onLibraryChanged={() => setLibraryRevision((value) => value + 1)}
              onSaved={() => setReload((value) => value + 1)}
            />
          )}
          <section
            className="panel p-6"
            aria-labelledby="study-results-heading"
          >
            <h2
              id="study-results-heading"
              ref={resultsHeading}
              tabIndex={-1}
              className="text-xl font-bold"
            >
              Sessions & measurements
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Active time uses five-second observations while the selected
              workspace is visible, focused, recently interacted with and
              outside a break. Inactivity begins after two minutes. Missing
              heartbeat gaps are capped at 15 seconds; these measures do not
              establish attention. Completion compares unfinished steps selected
              at session start with their final state.
            </p>
            <div
              className="mt-4 overflow-x-auto rounded-md border"
              role="region"
              aria-label="Study session results"
              tabIndex={0}
            >
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">
                  Session measurement summary
                </caption>
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="p-3">
                      Participant
                    </th>
                    <th scope="col" className="p-3">
                      Version / status
                    </th>
                    <th scope="col" className="p-3">
                      Active time
                    </th>
                    <th scope="col" className="p-3">
                      Steps completed
                    </th>
                    <th scope="col" className="p-3">
                      Raw TLX
                    </th>
                    <th scope="col" className="p-3">
                      Session control
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.sessions.map((session) => (
                    <tr key={session.id} className="border-b last:border-0">
                      <th
                        scope="row"
                        className="break-all p-3 font-mono text-xs font-normal"
                      >
                        {session.participantId}
                      </th>
                      <td className="p-3">
                        {session.condition}
                        <br />
                        {session.status}
                      </td>
                      <td className="p-3">
                        {Math.round(session.metrics.focus.activeMs / 1000)} s
                        <br />
                        <span className="text-xs text-muted-foreground">
                          {session.metrics.focus.observations} observations
                        </span>
                      </td>
                      <td className="p-3">
                        {session.metrics.completion.completionRate === null
                          ? "Not available"
                          : `${Math.round(session.metrics.completion.completionRate * 100)}%`}
                      </td>
                      <td className="p-3">
                        {session.metrics.rawTlx ?? "Not submitted"}
                      </td>
                      <td className="p-3">
                        {deletingId === session.id ? (
                          <div className="space-y-2">
                            <p
                              id={`delete-session-${session.id}`}
                              className="text-xs"
                            >
                              Permanently delete this session and all its
                              measurements?
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                ref={deleteConfirmation}
                                disabled={busy}
                                aria-busy={busy}
                                aria-describedby={`delete-session-${session.id}`}
                                variant="outline"
                                className="border-destructive text-destructive"
                                onClick={() => void deleteSession(session.id)}
                              >
                                Delete session
                              </Button>
                              <Button
                                disabled={busy}
                                variant="ghost"
                                onClick={() => cancelDeletion(session.id)}
                              >
                                Cancel deletion
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2">
                            {["active", "assessment"].includes(
                              session.status,
                            ) &&
                              (closingId === session.id ? (
                                <div className="space-y-2">
                                  <p className="text-xs">
                                    Close as incomplete? Recorded data stays
                                    available.
                                  </p>
                                  <Button
                                    disabled={busy}
                                    variant="outline"
                                    onClick={() =>
                                      void closeSession(session.id)
                                    }
                                  >
                                    Confirm close session
                                  </Button>
                                  <Button
                                    disabled={busy}
                                    variant="ghost"
                                    onClick={() => setClosingId("")}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  disabled={busy}
                                  variant="outline"
                                  onClick={() => {
                                    setDeletingId("");
                                    setClosingId(session.id);
                                  }}
                                >
                                  Close incomplete session
                                </Button>
                              ))}
                            <Button
                              ref={(node) => {
                                if (node)
                                  deleteButtons.current.set(session.id, node);
                                else deleteButtons.current.delete(session.id);
                              }}
                              disabled={busy}
                              type="button"
                              variant="ghost"
                              className="h-11 w-11 shrink-0 p-0 text-destructive hover:text-destructive"
                              aria-label={`Delete session ${session.id} and measurements`}
                              title="Delete session and measurements"
                              onClick={() => {
                                setClosingId("");
                                setNotice("");
                                setDeletingId(session.id);
                              }}
                            >
                              <Icon name="trash" className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              CSV exports exclude names, emails, document/task text and question
              wording. Raw event payloads use a strict metadata allowlist. Keep
              downloaded files securely and delete them under the consented
              retention policy; withdrawal cannot recall downloaded copies.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {["sessions", "events", "responses"].map((kind) => (
                <Button key={kind} variant="outline" asChild>
                  <a
                    href={`/api/study/export?kind=${kind}`}
                    onClick={() =>
                      track("study_researcher_action", { action: "export" })
                    }
                  >
                    Download {kind} CSV
                  </a>
                </Button>
              ))}
            </div>
          </section>
        </>
      ) : (
        !error && <p role="status">Loading researcher workspace…</p>
      )}
    </div>
  );
}
