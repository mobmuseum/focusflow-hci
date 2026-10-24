"use client";
import Link from "next/link";
import { useStudy } from "@/components/study/study-provider";
export function StudySessionBar() {
  const { status } = useStudy();
  if (!status.session) return null;
  const session = status.session;
  return (
    <aside
      aria-label="Study session"
      className="border-b bg-tint px-4 py-2 text-sm"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <span>
          {session.status === "active"
            ? "Study session running"
            : "Post-session assessment"}{" "}
          · {session.condition === "baseline" ? "Baseline" : "FocusFlow"}
        </span>
        <div className="flex flex-wrap gap-4">
          {session.docId && (
            <Link
              className="inline-flex min-h-11 items-center font-semibold text-primary"
              href={`/read/${session.docId}`}
            >
              Study reading
            </Link>
          )}
          {session.taskId && (
            <Link
              className="inline-flex min-h-11 items-center font-semibold text-primary"
              href={`/tasks/${session.taskId}`}
            >
              Study task
            </Link>
          )}
          <Link
            className="inline-flex min-h-11 items-center font-semibold text-primary"
            href="/study"
          >
            {session.status === "active"
              ? "Finish study session"
              : "Complete assessment"}
          </Link>
        </div>
      </div>
    </aside>
  );
}
