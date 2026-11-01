import { beforeEach, expect, it } from "vitest";
import { createUser } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { readTaskTimer, changeTaskTimer } from "@/lib/server/task-timer";
import {
  advanceTimer,
  remainingAt,
  timerLabel,
  type TaskTimer,
} from "@/lib/timer";
import type { StudyTask } from "@/lib/tasks";
let userId: string;
let task: StudyTask;
beforeEach(async () => {
  userId = await createUser("Timer user", null, null);
  task = await taskRepository.create(userId, {
    title: "Work",
    source: "manual",
    steps: [
      { text: "Read", estMinutes: 5 },
      { text: "Write", estMinutes: 10 },
    ],
  });
});
it("uses timestamps across background gaps, pause/resume and process-independent reads", async () => {
  let timer = await changeTaskTimer(
    userId,
    task.id,
    { action: "start", stepId: task.steps[0]!.id, version: null },
    10000,
  );
  expect(remainingAt(timer, 130000)).toBe(180000);
  timer = await changeTaskTimer(
    userId,
    task.id,
    { action: "pause", version: timer.version },
    130000,
  );
  expect(remainingAt(timer, 600000)).toBe(180000);
  expect(await readTaskTimer(userId)).toEqual(timer);
  timer = await changeTaskTimer(
    userId,
    task.id,
    { action: "resume", version: timer.version },
    600000,
  );
  expect(remainingAt(timer, 660000)).toBe(120000);
  await expect(
    async () =>
      await changeTaskTimer(
        userId,
        task.id,
        { action: "finish", version: timer.version },
        660000,
      ),
  ).rejects.toThrow("not ready");
  timer = await changeTaskTimer(
    userId,
    task.id,
    { action: "finish", version: timer.version },
    780000,
  );
  expect(timer.state).toBe("finished");
  expect(remainingAt(timer, 900000)).toBe(0);
  expect((await taskRepository.get(userId, task.id))!.steps[0]!.completed).toBe(
    false,
  );
});
it("prevents concurrent timers, foreign steps and stale controls", async () => {
  const otherUser = await createUser("Other", null, null);
  await expect(
    async () =>
      await changeTaskTimer(otherUser, task.id, {
        action: "start",
        stepId: task.steps[0]!.id,
        version: null,
      }),
  ).rejects.toThrow("Task not found");
  const other = await taskRepository.create(userId, {
    title: "Second",
    source: "manual",
    steps: [{ text: "Other", estMinutes: 5 }],
  });
  await expect(
    async () =>
      await changeTaskTimer(userId, task.id, {
        action: "start",
        stepId: other.steps[0]!.id,
        version: null,
      }),
  ).rejects.toThrow("Step not found");
  const timer = await changeTaskTimer(
    userId,
    task.id,
    { action: "start", stepId: task.steps[0]!.id, version: null },
    1000,
  );
  await expect(
    async () =>
      await changeTaskTimer(
        userId,
        other.id,
        { action: "start", stepId: other.steps[0]!.id, version: timer.version },
        1001,
      ),
  ).rejects.toThrow("current timer");
  await expect(
    async () =>
      await changeTaskTimer(
        userId,
        task.id,
        { action: "pause", version: 99 },
        1001,
      ),
  ).rejects.toThrow("another tab");
  expect(await readTaskTimer(otherUser)).toBeNull();
});
it("stops a completed step's timer and protects running steps from removal", async () => {
  await changeTaskTimer(userId, task.id, {
    action: "start",
    stepId: task.steps[0]!.id,
    version: null,
  });
  await expect(
    async () =>
      await taskRepository.mutate(userId, task.id, {
        action: "remove",
        stepId: task.steps[0]!.id,
        version: 0,
        timeZone: "UTC",
      }),
  ).rejects.toThrow("Reset");
  task = await taskRepository.mutate(userId, task.id, {
    action: "complete",
    stepId: task.steps[0]!.id,
    completed: true,
    version: 0,
    timeZone: "UTC",
  });
  expect((await readTaskTimer(userId))?.state).toBe("idle");
  await taskRepository.mutate(userId, task.id, {
    action: "remove",
    stepId: task.steps[0]!.id,
    version: task.version,
    timeZone: "UTC",
  });
  expect(await readTaskTimer(userId)).toBeNull();
});
it("clamps clock changes and formats boundaries without negative time", () => {
  const timer: TaskTimer = {
    taskId: "task",
    stepId: "step",
    state: "running",
    version: 0,
    durationMs: 300000,
    remainingMs: 300000,
    startedAt: 1000,
  };
  expect(remainingAt(timer, 0)).toBe(300000);
  expect(remainingAt(timer, 999999)).toBe(0);
  expect(timerLabel(299999)).toBe("5:00");
  expect(timerLabel(-1)).toBe("0:00");
  expect(advanceTimer(timer, "reset", 999999)).toMatchObject({
    state: "idle",
    startedAt: null,
    remainingMs: 300000,
  });
});
