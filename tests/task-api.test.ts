import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/tasks/route";
import { GET, PATCH } from "@/app/api/tasks/[taskId]/route";
import { PATCH as setGoal } from "@/app/api/tasks/progress/route";
import {
  GET as getTimer,
  PATCH as setTimer,
} from "@/app/api/tasks/[taskId]/timer/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { taskRepository } from "@/lib/server/task-repository";
import { telemetryEventSchema } from "@/lib/telemetry-schema";
import { randomUUID } from "node:crypto";
import { PATCH as changeCondition } from "@/app/api/participant/route";
import { changeTaskTimer, readTaskTimer } from "@/lib/server/task-timer";
let userId: string;
function request(body: unknown, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/tasks", {
    method: "POST",
    headers: {
      origin,
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
beforeEach(async () => {
  userId = await createUser("Task user", null, null);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(userId))!,
  );
});
afterEach(() => vi.unstubAllEnvs());
it("pauses a running timer when the participant condition changes", async () => {
  vi.stubEnv("ALLOW_CONDITION_SWITCH", "true");
  const task = await taskRepository.create(userId, {
    title: "Work",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  await changeTaskTimer(
    userId,
    task.id,
    { action: "start", stepId: task.steps[0]!.id, version: null },
    Date.now() - 5000,
  );
  expect(
    (await changeCondition(request({ condition: "baseline" }))).status,
  ).toBe(200);
  expect(await readTaskTimer(userId)).toMatchObject({
    state: "paused",
    startedAt: null,
  });
  expect((await readTaskTimer(userId))!.remainingMs).toBeLessThan(300000);
  expect((await repository.identity(userId))!.participant.condition).toBe(
    "baseline",
  );
});
it("keeps manual task creation/completion available in baseline while rejecting AI and goal scaffolds", async () => {
  const identity = (await repository.identity(userId))!;
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  const input = {
    title: "Checklist",
    steps: [{ text: "Read the question", estMinutes: 5 }],
  };
  expect((await POST(request({ ...input, source: "ai" }))).status).toBe(403);
  const created = await POST(request(input));
  expect(created.status).toBe(201);
  const { task } = await created.json();
  const response = await PATCH(
    request({
      action: "complete",
      stepId: task.steps[0].id,
      completed: true,
      version: 0,
    }),
    { params: Promise.resolve({ taskId: task.id }) },
  );
  expect(response.status).toBe(200);
  expect((await response.json()).task.steps[0].completed).toBe(true);
  expect((await setGoal(request({ goal: 5, timeZone: "UTC" }))).status).toBe(
    403,
  );
  const context = { params: Promise.resolve({ taskId: task.id }) };
  expect((await getTimer(request({}), context)).status).toBe(403);
  expect(
    (
      await setTimer(
        request({ action: "start", stepId: task.steps[0].id, version: null }),
        context,
      )
    ).status,
  ).toBe(403);
});
it("enforces same-origin and ownership at the API", async () => {
  const task = await taskRepository.create(userId, {
    title: "Private",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  expect(
    (
      await POST(
        request(
          { title: "X", steps: [{ text: "Read", estMinutes: 5 }] },
          "https://other.example",
        ),
      )
    ).status,
  ).toBe(403);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Other", null, null)))!,
  );
  expect(
    (await GET(request({}), { params: Promise.resolve({ taskId: task.id }) }))
      .status,
  ).toBe(404);
  expect(
    (
      await PATCH(request({ action: "rename", title: "Stolen", version: 0 }), {
        params: Promise.resolve({ taskId: task.id }),
      })
    ).status,
  ).toBe(404);
});
it("rejects task text and arbitrary values in task telemetry", () => {
  const event = {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    type: "task_created",
    payload: { taskId: randomUUID(), source: "manual", steps: 1 },
  };
  expect(telemetryEventSchema.safeParse(event).success).toBe(true);
  expect(
    telemetryEventSchema.safeParse({
      ...event,
      payload: { ...event.payload, title: "Private assignment" },
    }).success,
  ).toBe(false);
});
