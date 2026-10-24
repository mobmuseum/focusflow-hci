import "server-only";
import { randomUUID } from "node:crypto";
import type {
  CreateTask,
  DailyProgress,
  StudyTask,
  TaskMutation,
  TaskStep,
} from "@/lib/tasks";
import { createTaskSchema, localDay, taskMutationSchema } from "@/lib/tasks";
import { database } from "@/lib/server/db";
import { HttpError } from "@/lib/server/http";

export interface TaskRepository {
  list(userId: string): StudyTask[];
  get(userId: string, taskId: string): StudyTask | null;
  create(userId: string, input: CreateTask): StudyTask;
  mutate(userId: string, taskId: string, input: TaskMutation): StudyTask;
  daily(userId: string, timeZone?: string, now?: number): DailyProgress;
  goal(userId: string, value: number): void;
}
export const taskRepository: TaskRepository = {
  list(userId) {
    const rows = database()
      .prepare(
        "SELECT id FROM tasks WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId);
    return rows.map((row) => this.get(userId, String(row.id))!);
  },
  get(userId, taskId) {
    const row = database()
      .prepare(
        "SELECT id,title,source,created_at createdAt,version FROM tasks WHERE id = ? AND user_id = ?",
      )
      .get(taskId, userId);
    if (!row) return null;
    const steps = database()
      .prepare(
        "SELECT id,text,est_minutes estMinutes,completed,completed_at completedAt FROM subtasks WHERE task_id = ? ORDER BY position",
      )
      .all(taskId);
    return {
      ...row,
      steps: steps.map((step) => ({ ...step, completed: !!step.completed })),
    } as unknown as StudyTask;
  },
  create(userId, raw) {
    const input = createTaskSchema.parse(raw);
    const db = database();
    const id = randomUUID();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "INSERT INTO tasks (id,user_id,title,created_at,source) VALUES (?,?,?,?,?)",
      ).run(id, userId, input.title, new Date().toISOString(), input.source);
      const insert = db.prepare(
        "INSERT INTO subtasks (id,task_id,text,est_minutes,position) VALUES (?,?,?,?,?)",
      );
      input.steps.forEach((step, index) =>
        insert.run(randomUUID(), id, step.text, step.estMinutes, index),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return this.get(userId, id)!;
  },
  mutate(userId, taskId, raw) {
    const input = taskMutationSchema.parse(raw);
    const db = database();
    db.exec("BEGIN IMMEDIATE");
    try {
      const task = this.get(userId, taskId);
      if (!task) throw new HttpError(404, "Task not found.");
      if (task.version !== input.version)
        throw new HttpError(
          409,
          "This plan changed in another tab. Reload the latest plan before editing again.",
        );
      const step =
        "stepId" in input
          ? task.steps.find((item) => item.id === input.stepId)
          : undefined;
      if ("stepId" in input && !step)
        throw new HttpError(404, "Step not found.");
      switch (input.action) {
        case "rename":
          db.prepare(
            "UPDATE tasks SET title = ? WHERE id = ? AND user_id = ?",
          ).run(input.title, taskId, userId);
          break;
        case "add":
          if (task.steps.length >= 20)
            throw new HttpError(400, "Keep this plan to 20 steps or fewer.");
          db.prepare(
            "INSERT INTO subtasks (id,task_id,text,est_minutes,position) VALUES (?,?,?,?,?)",
          ).run(
            randomUUID(),
            taskId,
            input.text,
            input.estMinutes,
            task.steps.length,
          );
          break;
        case "edit":
          db.prepare(
            "UPDATE subtasks SET text = ?, est_minutes = ? WHERE id = ? AND task_id = ?",
          ).run(input.text, input.estMinutes, input.stepId, taskId);
          break;
        case "complete": {
          const now = new Date().toISOString();
          if (step!.completed !== input.completed) {
            if (input.completed)
              db.prepare(
                "UPDATE task_timers SET state='idle',remaining_ms=duration_ms,started_at=NULL,version=version+1 WHERE user_id = ? AND step_id = ? AND state IN ('running','paused')",
              ).run(userId, input.stepId);
            db.prepare(
              "UPDATE subtasks SET completed = ?, completed_at = ? WHERE id = ? AND task_id = ?",
            ).run(
              Number(input.completed),
              input.completed ? now : null,
              input.stepId,
              taskId,
            );
            const day = localDay(input.timeZone);
            if (input.completed)
              db.prepare(
                "INSERT OR IGNORE INTO step_completions (user_id,step_id,day,completed_at) VALUES (?,?,?,?)",
              ).run(userId, input.stepId, day, now);
            else
              db.prepare(
                "DELETE FROM step_completions WHERE user_id = ? AND step_id = ? AND day = ?",
              ).run(userId, input.stepId, day);
          }
          break;
        }
        case "remove":
          if (
            database()
              .prepare(
                "SELECT step_id FROM task_timers WHERE user_id = ? AND step_id = ? AND state IN ('running','paused')",
              )
              .get(userId, input.stepId)
          )
            throw new HttpError(
              409,
              "Reset this step's timer before removing the step.",
            );
          if (task.steps.length <= 1)
            throw new HttpError(400, "Keep at least one step in the plan.");
          db.prepare(
            "DELETE FROM task_timers WHERE user_id = ? AND step_id = ?",
          ).run(userId, input.stepId);
          db.prepare("DELETE FROM subtasks WHERE id = ? AND task_id = ?").run(
            input.stepId,
            taskId,
          );
          break;
        case "reorder": {
          if (
            input.stepIds.length !== task.steps.length ||
            new Set(input.stepIds).size !== task.steps.length ||
            input.stepIds.some(
              (id) => !task.steps.some((item) => item.id === id),
            )
          )
            throw new HttpError(
              400,
              "The reordered steps must match this plan.",
            );
          const update = db.prepare(
            "UPDATE subtasks SET position = ? WHERE id = ? AND task_id = ?",
          );
          input.stepIds.forEach((id, index) => update.run(index, id, taskId));
          break;
        }
      }
      // Normalize positions after removal so subsequent additions stay ordered.
      const rows = db
        .prepare("SELECT id FROM subtasks WHERE task_id = ? ORDER BY position")
        .all(taskId);
      rows.forEach((row, index) =>
        db
          .prepare("UPDATE subtasks SET position = ? WHERE id = ?")
          .run(index, String(row.id)),
      );
      db.prepare(
        "UPDATE tasks SET version = version + 1 WHERE id = ? AND user_id = ?",
      ).run(taskId, userId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return this.get(userId, taskId)!;
  },
  daily(userId, timeZone = "UTC", now = Date.now()) {
    const day = localDay(timeZone, now);
    const completed = Number(
      database()
        .prepare(
          "SELECT COUNT(*) count FROM step_completions WHERE user_id = ? AND day = ?",
        )
        .get(userId, day)?.count ?? 0,
    );
    const goal = Number(
      database()
        .prepare("SELECT daily_goal FROM task_preferences WHERE user_id = ?")
        .get(userId)?.daily_goal ?? 5,
    );
    return { day, completed, goal };
  },
  goal(userId, goal) {
    if (!Number.isInteger(goal) || goal < 1 || goal > 50)
      throw new HttpError(400, "Choose a daily goal from 1 to 50 steps.");
    database()
      .prepare(
        "INSERT INTO task_preferences (user_id,daily_goal) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET daily_goal = excluded.daily_goal",
      )
      .run(userId, goal);
  },
};

export function nextStep(task: StudyTask): TaskStep | undefined {
  return task.steps.find((step) => !step.completed);
}
