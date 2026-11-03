import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { taskRepository } from "@/lib/server/task-repository";
import { workspaceAccess } from "@/lib/server/workspace-condition";
import { workspaceCondition, workspaceFromPath } from "@/lib/condition";
import { database } from "@/lib/server/db";
import { createDocument } from "@/lib/documents";
import { courseStudyDraft } from "@/lib/study-consent";
import { defaultSettings } from "@/lib/settings";
import { POST as simplify } from "@/app/api/simplify/route";
import { POST as checkin } from "@/app/api/checkins/route";
import { POST as telemetry } from "@/app/api/telemetry/route";
import { PATCH as settings } from "@/app/api/settings/route";
import { PATCH as timer } from "@/app/api/tasks/[taskId]/timer/route";
import type { Identity } from "@/lib/models";

let identity: Identity;
const source =
  "Working memory holds information for a short time. Attention helps people follow an idea. This reading describes learning and effort.";
beforeEach(async () => {
  identity = (await repository.identity(
    await createUser("Returning reader", null, null),
  ))!;
  // Reproduce an existing account whose old study assignment was persisted globally.
  await database()
    .prepare("UPDATE participants SET condition='baseline' WHERE id=?")
    .run(identity.participant.id);
  const config = await studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(identity, config.version);
  identity = (await repository.identity(identity.userId))!;
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
});
afterEach(() => vi.unstubAllEnvs());
function request(
  path: string,
  body: unknown,
  workspace?: string,
  method = "POST",
) {
  const headers: Record<string, string> = {
    origin: "http://localhost:3000",
    host: "localhost:3000",
    "Content-Type": "application/json",
  };
  if (workspace) headers["X-FocusFlow-Workspace"] = workspace;
  return new Request(`http://localhost:3000/api/${path}`, {
    method,
    headers,
    body: JSON.stringify(body),
  });
}
async function reading() {
  const document = createDocument({
    title: "Reading",
    text: source,
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  return document;
}
async function setup(condition: "baseline" | "focusflow" = "baseline") {
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    condition,
  );
  const document = await reading();
  const personal = await reading();
  const quiz = await quizRepository.request(identity, document.id);
  await quizRepository.edit(identity.userId, quiz.id, 0, "approve", {
    questions: Array.from({ length: 5 }, (_, index) => ({
      prompt: `Which statement follows from the reading, question ${index + 1}?`,
      options: [
        "Short term information",
        "An invented theory",
        "Nothing is explained",
        "An unsupported claim",
      ],
      answer: 0,
      explanation: "The reading describes short term information.",
      sourceQuote: "Working memory holds information for a short time.",
    })),
  });
  const task = await taskRepository.create(identity.userId, {
    title: "Task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  return { document, personal, task };
}

it.each(["baseline", "focusflow"] as const)(
  "uses %s only for the active study resources and restores personal preferences on Finish",
  async (condition) => {
    const { document, personal, task } = await setup(condition);
    const preferences = {
      ...defaultSettings,
      fontSize: 24,
      bionic: true,
      theme: "dark" as const,
    };
    await repository.saveSettings(identity.userId, preferences);
    expect(identity.participant.condition).toBe("focusflow");
    expect(
      (await workspaceAccess(identity, { kind: "document", id: document.id }))
        .condition,
    ).toBe("focusflow");
    const session = await studyRepository.start(identity, {
      docId: document.id,
      taskId: task.id,
    });
    const status = await studyRepository.status(identity);
    for (const path of [`/read/${document.id}`, `/tasks/${task.id}`]) {
      const workspace = workspaceFromPath(path);
      expect(workspaceCondition(status, workspace)).toBe(condition);
      expect((await workspaceAccess(identity, workspace)).condition).toBe(
        condition,
      );
    }
    for (const path of [
      `/read/${personal.id}`,
      `/tasks/${randomUUID()}`,
      "/settings",
      "/dashboard",
      "/study",
    ]) {
      const workspace = workspaceFromPath(path);
      expect(workspaceCondition(status, workspace)).toBe("focusflow");
      expect(await workspaceAccess(identity, workspace)).toMatchObject({
        condition: "focusflow",
        studySessionId: null,
      });
    }
    expect((await workspaceAccess(identity)).condition).toBe(condition);
    await studyRepository.finish(identity, session.id);
    expect((await studyRepository.status(identity)).session?.status).toBe(
      "assessment",
    );
    const workspace = workspaceFromPath(`/read/${document.id}`);
    expect(
      workspaceCondition(await studyRepository.status(identity), workspace),
    ).toBe("focusflow");
    expect(await workspaceAccess(identity, workspace)).toMatchObject({
      condition: "focusflow",
      studySessionId: null,
    });
    expect(
      (await studyRepository.session(identity.participant.id, session.id))!
        .condition,
    ).toBe(condition);
    expect(await repository.settings(identity.userId)).toEqual(preferences);
    await studyRepository.abandon(identity, session.id);
  },
);

it("enforces baseline on the actual AI/timer target, isolates personal check-ins and uses the frozen condition for telemetry", async () => {
  const { document, personal, task } = await setup();
  const session = await studyRepository.start(identity, {
    docId: document.id,
    taskId: task.id,
  });
  expect(
    (
      await simplify(
        request(
          "simplify",
          { docId: document.id, selection: source },
          "/dashboard",
        ),
      )
    ).status,
  ).toBe(403);
  // Missing credentials verifies personal requests reach the AI boundary without making a provider call.
  expect(
    (
      await simplify(
        request("simplify", { docId: personal.id, selection: source }),
      )
    ).status,
  ).toBe(503);
  const timerContext = { params: Promise.resolve({ taskId: task.id }) };
  expect(
    (
      await timer(
        request(
          "tasks/timer",
          { action: "start", version: null, stepId: task.steps[0]!.id },
          "/dashboard",
          "PATCH",
        ),
        timerContext,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await settings(
        request("settings", defaultSettings, `/read/${document.id}`, "PATCH"),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await settings(
        request("settings", defaultSettings, `/read/${personal.id}`, "PATCH"),
      )
    ).status,
  ).toBe(200);
  expect(
    (await checkin(request("checkins", { effort: 3 }, `/read/${document.id}`)))
      .status,
  ).toBe(403);
  const response = await checkin(
    request("checkins", { effort: 3 }, `/read/${personal.id}`),
  );
  expect(response.status).toBe(200);
  const { id } = await response.json();
  expect(
    (await database()
      .prepare("SELECT session_id FROM checkins WHERE id=?")
      .get(id))!.session_id,
  ).not.toBe(session.id);
  const event = {
    id: randomUUID(),
    type: "page_viewed",
    studySessionId: session.id,
    timestamp: new Date().toISOString(),
    payload: { page: "reader" },
  };
  expect(
    (await telemetry(request("telemetry", { events: [event] }))).status,
  ).toBe(204);
  expect(
    (await database()
      .prepare("SELECT condition FROM events WHERE id=?")
      .get(event.id))!.condition,
  ).toBe("baseline");
  await studyRepository.finish(identity, session.id);
  expect(
    (
      await simplify(
        request("simplify", { docId: document.id, selection: source }),
      )
    ).status,
  ).toBe(503);
  expect(
    (
      await timer(
        request(
          "tasks/timer",
          { action: "start", version: null, stepId: task.steps[0]!.id },
          undefined,
          "PATCH",
        ),
        timerContext,
      )
    ).status,
  ).toBe(200);
  await studyRepository.abandon(identity, session.id);
});

it.each(["withdraw", "abandon", "delete", "expire"] as const)(
  "restores FocusFlow after %s without relying on an account condition rewrite",
  async (action) => {
    const { document, task } = await setup();
    const session = await studyRepository.start(identity, {
      docId: document.id,
      taskId: task.id,
    });
    if (action === "withdraw") await studyRepository.withdraw(identity);
    if (action === "abandon")
      await studyRepository.abandon(identity, session.id);
    if (action === "delete") {
      await database()
        .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
        .run(identity.userId, new Date().toISOString());
      await studyRepository.deleteSession(identity.userId, session.id);
    }
    if (action === "expire")
      await database()
        .prepare(
          "UPDATE study_enrollments SET expires_at=? WHERE participant_id=?",
        )
        .run(Date.now() - 1, identity.participant.id);
    const workspace = workspaceFromPath(`/read/${document.id}`);
    expect((await workspaceAccess(identity, workspace)).condition).toBe(
      "focusflow",
    );
    expect(
      workspaceCondition(await studyRepository.status(identity), workspace),
    ).toBe("focusflow");
  },
);
