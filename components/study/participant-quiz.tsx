"use client";
import { useEffect, useState, type FormEvent } from "react";
import { studyRequest } from "@/lib/study-client";
import type { PublicQuiz } from "@/lib/study-quiz";
import type { StudyStatus } from "@/lib/study";
import { track, flushTelemetry } from "@/lib/telemetry";
import { useStudy } from "@/components/study/study-provider";
import { Button } from "@/components/ui/button";
export function ParticipantQuiz({ sessionId }: { sessionId: string }) {
  const { adopt } = useStudy();
  const [quiz, setQuiz] = useState<PublicQuiz | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void studyRequest<{ quiz: PublicQuiz | null }>(
      `/api/study/quiz?sessionId=${sessionId}`,
    )
      .then((result) => {
        if (!cancelled) {
          setQuiz(result.quiz);
          setError("");
        }
      })
      .catch(() => {
        if (!cancelled)
          setError(
            "The reviewed quiz could not load. Retry when your connection returns.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, reload]);
  async function send(skip: boolean) {
    if (!quiz) return;
    setBusy(true);
    setError("");
    try {
      const result = await studyRequest<{ status: StudyStatus }>(
        "/api/study/quiz",
        "POST",
        {
          action: skip ? "skip" : "submit",
          sessionId,
          ...(skip
            ? {}
            : { answers: quiz.questions.map((_, index) => answers[index]) }),
        },
      );
      track("study_quiz_changed", {
        action: skip ? "skip" : "submit",
        quizId: quiz.id,
      });
      await flushTelemetry();
      adopt(result.status);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Answers could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel p-6 sm:p-8" aria-labelledby="quiz-heading">
      <h2 id="quiz-heading" tabIndex={-1} className="text-xl font-bold">
        Reading comprehension
      </h2>
      <p className="mt-3 text-sm text-muted-foreground">
        Five questions checked by a researcher. Choose one answer each. You can
        skip this assessment.
      </p>
      {quiz ? (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void send(false);
          }}
        >
          <fieldset disabled={busy} className="mt-5 space-y-6">
            {quiz.questions.map((question, index) => (
              <fieldset key={index}>
                <legend className="mb-3 font-semibold">
                  {index + 1}. {question.prompt}
                </legend>
                {question.options.map((option, optionIndex) => (
                  <label
                    key={optionIndex}
                    className="mb-2 flex min-h-11 items-start gap-3 rounded-md border p-3 text-sm [overflow-wrap:anywhere]"
                  >
                    <input
                      type="radio"
                      name={`question-${index}`}
                      required
                      value={optionIndex}
                      checked={answers[index] === optionIndex}
                      onChange={() =>
                        setAnswers({ ...answers, [index]: optionIndex })
                      }
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
                    />
                    {option}
                  </label>
                ))}
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-3">
              <Button>Submit quiz answers</Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void send(true)}
              >
                Skip quiz
              </Button>
            </div>
          </fieldset>
        </form>
      ) : (
        <p className="mt-3 text-sm" role="status">
          Loading reviewed quiz…
        </p>
      )}
      {error && (
        <div className="mt-3">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          {!quiz && (
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => setReload(reload + 1)}
            >
              Retry quiz
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
