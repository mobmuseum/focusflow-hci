import { beforeEach, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createUser } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { migrateDatabase } from "@/lib/server/migrations";
import {
  generatedPlanSchema,
  localDay,
  progressOf,
  type StudyTask,
} from "@/lib/tasks";
let owner: string;
let other: string;
let task: StudyTask;
beforeEach(async () => {
  owner = await createUser("Owner", null, null);
  other = await createUser("Other", null, null);
  task = await taskRepository.create(owner, {
    title: "Assignment",
    source: "manual",
    steps: [
      { text: "Read the brief", estMinutes: 5 },
      { text: "Draft a plan", estMinutes: 15 },
    ],
  });
});
it("owns every task and rejects foreign steps and stale edits", async () => {
  expect(await taskRepository.get(other, task.id)).toBeNull();
  expect(await taskRepository.list(other)).toEqual([]);
  await expect(
    async () =>
      await taskRepository.mutate(other, task.id, {
        action: "rename",
        title: "Stolen",
        version: 0,
        timeZone: "UTC",
      }),
  ).rejects.toThrow("Task not found");
  const foreign = await taskRepository.create(other, {
    title: "Private",
    source: "manual",
    steps: [{ text: "Private step", estMinutes: 5 }],
  });
  await expect(
    async () =>
      await taskRepository.mutate(owner, task.id, {
        action: "edit",
        stepId: foreign.steps[0]!.id,
        text: "Changed",
        estMinutes: 5,
        version: 0,
        timeZone: "UTC",
      }),
  ).rejects.toThrow("Step not found");
  await taskRepository.mutate(owner, task.id, {
    action: "rename",
    title: "Renamed",
    version: 0,
    timeZone: "UTC",
  });
  await expect(
    async () =>
      await taskRepository.mutate(owner, task.id, {
        action: "rename",
        title: "Old tab",
        version: 0,
        timeZone: "UTC",
      }),
  ).rejects.toThrow("another tab");
  expect((await taskRepository.get(owner, task.id))?.title).toBe("Renamed");
});
it("reorders exact step sets and preserves edits/completions", async () => {
  const ids = task.steps.map((step) => step.id);
  await expect(
    async () =>
      await taskRepository.mutate(owner, task.id, {
        action: "reorder",
        stepIds: [ids[0]!, ids[0]!],
        version: 0,
        timeZone: "UTC",
      }),
  ).rejects.toThrow("match this plan");
  task = await taskRepository.mutate(owner, task.id, {
    action: "reorder",
    stepIds: [...ids].reverse(),
    version: 0,
    timeZone: "UTC",
  });
  expect(task.steps.map((step) => step.id)).toEqual([...ids].reverse());
  task = await taskRepository.mutate(owner, task.id, {
    action: "complete",
    stepId: ids[0]!,
    completed: true,
    version: task.version,
    timeZone: "UTC",
  });
  expect(progressOf(task.steps)).toEqual({
    completed: 1,
    total: 2,
    fraction: 0.5,
  });
  task = await taskRepository.mutate(owner, task.id, {
    action: "edit",
    stepId: ids[0]!,
    text: "Edited",
    estMinutes: 10,
    version: task.version,
    timeZone: "UTC",
  });
  expect(task.steps[1]).toMatchObject({
    text: "Edited",
    completed: true,
    estMinutes: 10,
  });
});
it("counts unique completed steps per local day and supports undo and persistent goals", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-10-24T22:30:00Z"));
    for (const completed of [true, true, false, true])
      task = await taskRepository.mutate(owner, task.id, {
        action: "complete",
        stepId: task.steps[0]!.id,
        completed,
        version: task.version,
        timeZone: "Asia/Karachi",
      });
    expect(await taskRepository.daily(owner, "Asia/Karachi")).toMatchObject({
      day: "2026-10-25",
      completed: 1,
      goal: 5,
    });
    expect((await taskRepository.daily(owner, "UTC")).completed).toBe(0);
    await taskRepository.goal(owner, 7);
    expect((await taskRepository.daily(owner, "Asia/Karachi")).goal).toBe(7);
    expect((await taskRepository.daily(other, "Asia/Karachi")).completed).toBe(
      0,
    );
    vi.setSystemTime(new Date("2026-10-25T22:30:00Z"));
    expect((await taskRepository.daily(owner, "Asia/Karachi")).completed).toBe(
      0,
    );
  } finally {
    vi.useRealTimers();
  }
});
it("migrates version-one task data without replacing it and is idempotent", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE tasks (id TEXT, title TEXT); CREATE TABLE subtasks (id TEXT, text TEXT); INSERT INTO tasks VALUES ('kept','My task'); PRAGMA user_version=1;",
    );
    migrateDatabase(db);
    migrateDatabase(db);
    expect(db.prepare("SELECT * FROM tasks").get()).toMatchObject({
      id: "kept",
      title: "My task",
      version: 0,
      source: "manual",
    });
    expect(
      db
        .prepare("PRAGMA table_info(subtasks)")
        .all()
        .some((row) => row.name === "completed_at"),
    ).toBe(true);
  } finally {
    db.close();
  }
});
it("rejects malformed model plans and respects calendar boundaries", () => {
  expect(
    generatedPlanSchema.safeParse({
      title: "A plan",
      steps: [{ text: "One", estMinutes: 2 }],
    }).success,
  ).toBe(false);
  expect(localDay("America/New_York", Date.parse("2026-10-25T01:00:00Z"))).toBe(
    "2026-10-24",
  );
});
