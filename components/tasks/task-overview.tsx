import Link from "next/link";
import type { Condition } from "@/lib/condition";
import { conditionPolicy } from "@/lib/condition";
import { progressOf, type StudyTask } from "@/lib/tasks";
import { ProgressRing } from "@/components/tasks/progress-ring";
import { Icon } from "@/components/ui/icon";
export function TaskOverview({
  tasks,
  condition,
}: {
  tasks: StudyTask[];
  condition: Condition;
}) {
  const rings = conditionPolicy(condition).momentum;
  return (
    <section
      className="panel mt-8 p-6 sm:p-8"
      aria-labelledby="task-overview-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="task-overview-heading" className="text-xl font-bold">
          Your tasks
        </h2>
        <Link
          href="/tasks"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"
        >
          All tasks
          <Icon name="arrow" />
        </Link>
      </div>
      {tasks.length ? (
        <ul className="mt-4 grid gap-3 md:grid-cols-3">
          {tasks.slice(0, 3).map((task) => {
            const progress = progressOf(task.steps);
            return (
              <li key={task.id}>
                <Link
                  href={`/tasks/${task.id}`}
                  className="flex h-full items-center gap-3 rounded-md border p-4 hover:bg-tint"
                >
                  {rings && (
                    <ProgressRing
                      completed={progress.completed}
                      total={progress.total}
                      label={`Progress for ${task.title}`}
                      small
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold">{task.title}</h3>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {progress.completed} of {progress.total} steps complete
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          Turn an assignment into a plan, or write your own checklist.{" "}
          <Link
            href="/tasks"
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
          >
            Create your first task
          </Link>
        </p>
      )}
    </section>
  );
}
