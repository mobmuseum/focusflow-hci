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
  list(userId: string): Promise<StudyTask[]>;
  get(userId: string, taskId: string): Promise<StudyTask | null>;
  create(userId: string, input: CreateTask): Promise<StudyTask>;
  mutate(
    userId: string,
    taskId: string,
    input: TaskMutation,
  ): Promise<StudyTask>;
  daily(
    userId: string,
    timeZone?: string,
    now?: number,
  ): Promise<DailyProgress>;
  goal(userId: string, value: number): Promise<void>;
}
export const taskRepository: TaskRepository = {
  async list(userId) {
    const rows = await database()
      .prepare(
        "SELECT id FROM tasks WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId);
    return Promise.all(
      rows.map(async (row) => (await this.get(userId, String(row.id)))!),
    );
  },
  async get(userId, taskId) {
    const row = await database()
      .prepare(
        'SELECT id,title,source,created_at "createdAt",version FROM tasks WHERE id = ? AND user_id = ?',
      )
      .get(taskId, userId);
    if (!row) return null;
    const steps = await database()
      .prepare(
        'SELECT id,text,est_minutes "estMinutes",completed,completed_at "completedAt" FROM subtasks WHERE task_id = ? ORDER BY position',
      )
      .all(taskId);
    return {
      ...row,
      steps: steps.map((step) => ({ ...step, completed: !!step.completed })),
    } as unknown as StudyTask;
  },
  async create(userId, raw) {
    const input = createTaskSchema.parse(raw);
    const db = database();
    const id = randomUUID();
    await db.transaction(async () => {
      await db
        .prepare(
          "INSERT INTO tasks (id,user_id,title,created_at,source) VALUES (?,?,?,?,?)",
        )
        .run(id, userId, input.title, new Date().toISOString(), input.source);
      const insert = db.prepare(
        "INSERT INTO subtasks (id,task_id,text,est_minutes,position) VALUES (?,?,?,?,?)",
      );
      for (const [index, step] of input.steps.entries())
        await insert.run(randomUUID(), id, step.text, step.estMinutes, index);
    });
    return (await this.get(userId, id))!;
  },
  async mutate(userId, taskId, raw) {
    const input = taskMutationSchema.parse(raw);
    const db = database();
    await db.transaction(async () => {
      const task = await this.get(userId, taskId);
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
          await db
            .prepare("UPDATE tasks SET title = ? WHERE id = ? AND user_id = ?")
            .run(input.title, taskId, userId);
          break;
        case "add":
          if (task.steps.length >= 20)
            throw new HttpError(400, "Keep this plan to 20 steps or fewer.");
          await db
            .prepare(
              "INSERT INTO subtasks (id,task_id,text,est_minutes,position) VALUES (?,?,?,?,?)",
            )
            .run(
              randomUUID(),
              taskId,
              input.text,
              input.estMinutes,
              task.steps.length,
            );
          break;
        case "edit":
          await db
            .prepare(
              "UPDATE subtasks SET text = ?, est_minutes = ? WHERE id = ? AND task_id = ?",
            )
            .run(input.text, input.estMinutes, input.stepId, taskId);
          break;
        case "complete": {
          const now = new Date().toISOString();
          if (step!.completed !== input.completed) {
            if (input.completed)
              await db
                .prepare(
                  "UPDATE task_timers SET state='idle',remaining_ms=duration_ms,started_at=NULL,version=version+1 WHERE user_id = ? AND step_id = ? AND state IN ('running','paused')",
                )
                .run(userId, input.stepId);
            await db
              .prepare(
                "UPDATE subtasks SET completed = ?, completed_at = ? WHERE id = ? AND task_id = ?",
              )
              .run(
                Number(input.completed),
                input.completed ? now : null,
                input.stepId,
                taskId,
              );
            const day = localDay(input.timeZone);
            if (input.completed)
              await db
                .prepare(
                  "INSERT INTO step_completions (user_id,step_id,day,completed_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
                )
                .run(userId, input.stepId, day, now);
            else
              await db
                .prepare(
                  "DELETE FROM step_completions WHERE user_id = ? AND step_id = ? AND day = ?",
                )
                .run(userId, input.stepId, day);
          }
          break;
        }
        case "remove":
          if (
            await database()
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
          await db
            .prepare(
              "DELETE FROM task_timers WHERE user_id = ? AND step_id = ?",
            )
            .run(userId, input.stepId);
          await db
            .prepare("DELETE FROM subtasks WHERE id = ? AND task_id = ?")
            .run(input.stepId, taskId);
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
          for (const [index, id] of input.stepIds.entries())
            await update.run(index, id, taskId);
          break;
        }
      }
      // Normalize positions after removal so subsequent additions stay ordered.
      const rows = await db
        .prepare("SELECT id FROM subtasks WHERE task_id = ? ORDER BY position")
        .all(taskId);
      for (const [index, row] of rows.entries())
        await db
          .prepare("UPDATE subtasks SET position = ? WHERE id = ?")
          .run(index, String(row.id));
      await db
        .prepare(
          "UPDATE tasks SET version = version + 1 WHERE id = ? AND user_id = ?",
        )
        .run(taskId, userId);
    });
    return (await this.get(userId, taskId))!;
  },
  async daily(userId, timeZone = "UTC", now = Date.now()) {
    const day = localDay(timeZone, now);
    const completed = Number(
      (
        await database()
          .prepare(
            "SELECT COUNT(*) count FROM step_completions WHERE user_id = ? AND day = ?",
          )
          .get(userId, day)
      )?.count ?? 0,
    );
    const goal = Number(
      (
        await database()
          .prepare("SELECT daily_goal FROM task_preferences WHERE user_id = ?")
          .get(userId)
      )?.daily_goal ?? 5,
    );
    return { day, completed, goal };
  },
  async goal(userId, goal) {
    if (!Number.isInteger(goal) || goal < 1 || goal > 50)
      throw new HttpError(400, "Choose a daily goal from 1 to 50 steps.");
    await database()
      .prepare(
        "INSERT INTO task_preferences (user_id,daily_goal) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET daily_goal = excluded.daily_goal",
      )
      .run(userId, goal);
  },
};

export function nextStep(task: StudyTask): TaskStep | undefined {
  return task.steps.find((step) => !step.completed);
}
