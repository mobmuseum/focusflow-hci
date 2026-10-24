"use client";
import { useState } from "react";
import Link from "next/link";
import { conditionPolicy } from "@/lib/condition";
import { progressOf, type StudyTask, type TaskPlan } from "@/lib/tasks";
import { useApp } from "@/components/app-provider";
import { BriefForm } from "@/components/tasks/brief-form";
import { PlanDraft } from "@/components/tasks/plan-draft";
import { Icon } from "@/components/ui/icon";
import { DailyProgress } from "@/components/tasks/daily-progress";
import { ProgressRing } from "@/components/tasks/progress-ring";
export function TasksHome({ tasks }: { tasks: StudyTask[] }) {
  const policy = conditionPolicy(useApp().identity.participant.condition);
  const [draft, setDraft] = useState<{
    plan: TaskPlan;
    source: "manual" | "ai";
  } | null>(null);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 lg:px-10"
    >
      <header className="mb-8">
        <p className="eyebrow text-secondary">One step at a time</p>
        <h1 className="mt-3 text-3xl font-bold">
          {policy.decompose ? "Break down your assignment" : "Your tasks"}
        </h1>
        <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">
          {policy.decompose
            ? "Bring your brief, review a suggested plan, and choose a place to begin."
            : "Create and edit your task checklists. Check off steps as you finish them."}
        </p>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="space-y-5">
          <BriefForm
            reviewing={!!draft}
            onDraft={(plan, source) => setDraft({ plan, source })}
          />
          {policy.momentum && <DailyProgress />}
        </div>
        {draft ? (
          <PlanDraft
            plan={draft.plan}
            source={draft.source}
            onDiscard={() => setDraft(null)}
          />
        ) : (
          <section aria-labelledby="plans-heading" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="plans-heading" className="text-xl font-bold">
                Your plans
              </h2>
              <span className="text-sm text-muted-foreground">
                {tasks.length} {tasks.length === 1 ? "plan" : "plans"}
              </span>
            </div>
            {tasks.length ? (
              <ul className="space-y-3">
                {tasks.map((task) => {
                  const progress = progressOf(task.steps);
                  return (
                    <li key={task.id}>
                      <Link
                        href={`/tasks/${task.id}`}
                        className="panel flex items-center gap-4 p-5 hover:border-primary"
                      >
                        {policy.momentum ? (
                          <ProgressRing
                            completed={progress.completed}
                            total={progress.total}
                            label={`Progress for ${task.title}`}
                            small
                          />
                        ) : (
                          <Icon
                            name="tasks"
                            className="shrink-0 text-primary"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <h3 className="break-words font-semibold">
                            {task.title}
                          </h3>
                          <p className="mt-2 text-sm text-muted-foreground">
                            {progress.completed} of {progress.total} steps
                            complete
                          </p>
                        </div>
                        <Icon name="arrow" className="shrink-0" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="panel p-8 text-center">
                <Icon
                  name="tasks"
                  className="mx-auto mb-4 h-9 w-9 text-primary"
                />
                <h3 className="font-semibold">Room for your next step</h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {policy.decompose
                    ? "Paste an assignment brief, or create a plan manually. You can edit every step."
                    : "Choose New checklist to create your first task."}
                </p>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
