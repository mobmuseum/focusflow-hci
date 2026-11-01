import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/breaks/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { taskRepository } from "@/lib/server/task-repository";
import { changeTaskTimer, readTaskTimer } from "@/lib/server/task-timer";
function request() {
  return new Request("http://localhost:3000/api/breaks", {
    method: "POST",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
}
beforeEach(async () => {
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Worker", null, null)))!,
  );
});
it("pauses only the account's running timer, preserves the task and is idempotent", async () => {
  const identity = await requireIdentity();
  const task = await taskRepository.create(identity.userId, {
    title: "Work",
    source: "manual",
    steps: [{ text: "Read a paper", estMinutes: 5 }],
  });
  const timer = await changeTaskTimer(
    identity.userId,
    task.id,
    { action: "start", stepId: task.steps[0]!.id, version: null },
    Date.now() - 60000,
  );
  const other = await createUser("Other", null, null);
  const otherTask = await taskRepository.create(other, {
    title: "Other",
    source: "manual",
    steps: [{ text: "Other work", estMinutes: 5 }],
  });
  await changeTaskTimer(other, otherTask.id, {
    action: "start",
    stepId: otherTask.steps[0]!.id,
    version: null,
  });
  const result = await POST(request());
  expect(result.status).toBe(200);
  expect((await result.json()).pausedTimer).toMatchObject({
    state: "paused",
    version: timer.version + 1,
  });
  expect(
    (await readTaskTimer(identity.userId))!.remainingMs,
  ).toBeLessThanOrEqual(240000);
  expect((await readTaskTimer(other))!.state).toBe("running");
  expect(
    (await taskRepository.get(identity.userId, task.id))!.steps[0]!.completed,
  ).toBe(false);
  expect((await (await POST(request())).json()).pausedTimer).toBeNull();
  expect((await readTaskTimer(identity.userId))!.state).toBe("paused");
});
it("rejects baseline before changing a timer", async () => {
  const identity = await requireIdentity();
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  expect((await POST(request())).status).toBe(403);
});
