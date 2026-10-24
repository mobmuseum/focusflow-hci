import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/tasks/route";
import { GET, PATCH } from "@/app/api/tasks/[taskId]/route";
import { PATCH as setGoal } from "@/app/api/tasks/progress/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { taskRepository } from "@/lib/server/task-repository";
import { telemetryEventSchema } from "@/lib/telemetry-schema";
import { randomUUID } from "node:crypto";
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
beforeEach(() => {
  userId = createUser("Task user", null, null);
  vi.mocked(requireIdentity).mockResolvedValue(repository.identity(userId)!);
});
it("keeps manual task creation/completion available in baseline while rejecting AI and goal scaffolds", async () => {
  const identity = repository.identity(userId)!;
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
});
it("enforces same-origin and ownership at the API", async () => {
  const task = taskRepository.create(userId, {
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
    repository.identity(createUser("Other", null, null))!,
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
