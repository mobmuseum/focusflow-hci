import "server-only";
import type { TaskTimer, TimerAction } from "@/lib/timer";
import { advanceTimer, remainingAt, timerActionSchema } from "@/lib/timer";
import { database } from "@/lib/server/db";
import { taskRepository } from "@/lib/server/task-repository";
import { HttpError } from "@/lib/server/http";
export async function readTaskTimer(userId: string): Promise<TaskTimer | null> {
  const row = await database()
    .prepare(
      'SELECT task_id "taskId",step_id "stepId",duration_ms "durationMs",remaining_ms "remainingMs",started_at "startedAt",state,version FROM task_timers WHERE user_id = ?',
    )
    .get(userId);
  return row ? (row as unknown as TaskTimer) : null;
}
export async function changeTaskTimer(
  userId: string,
  taskId: string,
  raw: TimerAction,
  now = Date.now(),
) {
  const input = timerActionSchema.parse(raw);
  const db = database();
  return await db.transaction(async () => {
    const task = await taskRepository.get(userId, taskId);
    if (!task) throw new HttpError(404, "Task not found.");
    const previous = await readTaskTimer(userId);
    if ((previous?.version ?? null) !== input.version)
      throw new HttpError(
        409,
        "The timer changed in another tab. Reload its latest state before continuing.",
      );
    let timer: TaskTimer;
    if (input.action === "start") {
      const step = task.steps.find((item) => item.id === input.stepId);
      if (!step) throw new HttpError(404, "Step not found.");
      if (step.completed)
        throw new HttpError(400, "Choose an unfinished step to work on.");
      if (
        previous &&
        ["running", "paused"].includes(previous.state) &&
        remainingAt(previous, now) > 0
      )
        throw new HttpError(
          409,
          "Reset the current timer before starting another step. You can pause it to return to this step later.",
        );
      timer = {
        taskId,
        stepId: step.id,
        durationMs: step.estMinutes * 60000,
        remainingMs: step.estMinutes * 60000,
        startedAt: now,
        state: "running",
        version: (previous?.version ?? -1) + 1,
      };
    } else {
      if (!previous || previous.taskId !== taskId)
        throw new HttpError(404, "No timer for this task was found.");
      try {
        timer = advanceTimer(previous, input.action, now);
      } catch {
        throw new HttpError(
          409,
          "The timer is not ready for that action. Reload its latest state.",
        );
      }
    }
    await db
      .prepare(
        "INSERT INTO task_timers (user_id,task_id,step_id,duration_ms,remaining_ms,started_at,state,version) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET task_id=excluded.task_id,step_id=excluded.step_id,duration_ms=excluded.duration_ms,remaining_ms=excluded.remaining_ms,started_at=excluded.started_at,state=excluded.state,version=excluded.version",
      )
      .run(
        userId,
        timer.taskId,
        timer.stepId,
        timer.durationMs,
        timer.remainingMs,
        timer.startedAt,
        timer.state,
        timer.version,
      );
    return timer;
  });
}
