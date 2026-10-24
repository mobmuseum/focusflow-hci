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
beforeEach(() => {
  vi.mocked(requireIdentity).mockResolvedValue(
    repository.identity(createUser("Worker", null, null))!,
  );
});
it("pauses only the account's running timer, preserves the task and is idempotent", async () => {
  const identity = await requireIdentity();
  const task = taskRepository.create(identity.userId, {
    title: "Work",
    source: "manual",
    steps: [{ text: "Read a paper", estMinutes: 5 }],
  });
  const timer = changeTaskTimer(
    identity.userId,
    task.id,
    { action: "start", stepId: task.steps[0]!.id, version: null },
    Date.now() - 60000,
  );
  const other = createUser("Other", null, null);
  const otherTask = taskRepository.create(other, {
    title: "Other",
    source: "manual",
    steps: [{ text: "Other work", estMinutes: 5 }],
  });
  changeTaskTimer(other, otherTask.id, {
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
  expect(readTaskTimer(identity.userId)!.remainingMs).toBeLessThanOrEqual(
    240000,
  );
  expect(readTaskTimer(other)!.state).toBe("running");
  expect(
    taskRepository.get(identity.userId, task.id)!.steps[0]!.completed,
  ).toBe(false);
  expect((await (await POST(request())).json()).pausedTimer).toBeNull();
  expect(readTaskTimer(identity.userId)!.state).toBe("paused");
});
it("rejects baseline before changing a timer", async () => {
  const identity = await requireIdentity();
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  expect((await POST(request())).status).toBe(403);
});
