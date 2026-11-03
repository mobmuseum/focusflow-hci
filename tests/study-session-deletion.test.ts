import { beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { DELETE } from "@/app/api/study/researcher/sessions/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { taskRepository } from "@/lib/server/task-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { changeTaskTimer, readTaskTimer } from "@/lib/server/task-timer";
import {
  eventExport,
  responseExport,
  sessionExport,
} from "@/lib/server/study-reporting";
import { createDocument } from "@/lib/documents";
import { courseStudyDraft } from "@/lib/study-consent";
import type { Identity } from "@/lib/models";

let participant: Identity;
let researcher: Identity;
beforeEach(async () => {
  participant = (await repository.identity(
    await createUser("Participant", null, null),
  ))!;
  researcher = (await repository.identity(
    await createUser("Researcher", null, null),
  ))!;
  await database()
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(researcher.userId, new Date().toISOString());
  const config = await studyRepository.saveConfig(
    researcher.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(participant, config.version);
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
});
function request(body: unknown, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/study/researcher/sessions", {
    method: "DELETE",
    headers: {
      origin,
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
async function start(condition: "baseline" | "focusflow" = "baseline") {
  await studyRepository.assign(
    researcher.userId,
    participant.participant.id,
    condition,
  );
  const task = await taskRepository.create(participant.userId, {
    title: "Keep task",
    source: "manual",
    steps: [{ text: "Keep step", estMinutes: 5 }],
  });
  const session = await studyRepository.start(participant, {
    docId: null,
    taskId: task.id,
  });
  return { task, session };
}

it("rejects participants, cross-origin requests, invalid input and non-study sessions", async () => {
  const { session } = await start();
  vi.mocked(requireIdentity).mockResolvedValue(participant);
  expect(
    (await DELETE(request({ sessionId: session.id, researcher: true }))).status,
  ).toBe(403);
  await expect(
    studyRepository.deleteSession(participant.userId, session.id),
  ).rejects.toThrow("Researcher access");
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  expect(
    (await DELETE(request({ sessionId: session.id }, "https://other.example")))
      .status,
  ).toBe(403);
  for (const body of [
    {},
    { sessionId: "bad" },
    { sessionId: session.id, participantId: participant.participant.id },
  ])
    expect((await DELETE(request(body))).status).toBe(400);
  const ordinaryId = randomUUID();
  await database()
    .prepare(
      "INSERT INTO sessions(id,participant_id,started_at) VALUES (?,?,?)",
    )
    .run(ordinaryId, participant.participant.id, new Date().toISOString());
  expect((await DELETE(request({ sessionId: ordinaryId }))).status).toBe(404);
  expect((await DELETE(request({ sessionId: randomUUID() }))).status).toBe(404);
  expect(
    await database()
      .prepare("SELECT id FROM sessions WHERE id=?")
      .get(ordinaryId),
  ).toBeTruthy();
  expect(
    await studyRepository.current(participant.participant.id),
  ).toMatchObject({ id: session.id });
  await studyRepository.abandon(participant, session.id);
});

it.each(["baseline", "focusflow"] as const)(
  "deletes only the selected %s session and all its measurements, while keeping the quiz and personal data",
  async (condition) => {
    await studyRepository.assign(
      researcher.userId,
      participant.participant.id,
      condition,
    );
    const source =
      "Working memory holds information for a short time. Attention helps people follow an idea. This reading describes learning and effort.";
    const document = createDocument({
      title: "Keep document",
      text: source,
      format: "paste",
      pageCount: 1,
    });
    await repository.saveDocument(participant.userId, document);
    const quiz = await quizRepository.request(participant, document.id);
    await quizRepository.edit(researcher.userId, quiz.id, 0, "approve", {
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
    const task = await taskRepository.create(participant.userId, {
      title: "Keep task",
      source: "manual",
      steps: [{ text: "Keep step", estMinutes: 5 }],
    });
    const selection = { docId: document.id, taskId: task.id };
    const session = await studyRepository.start(participant, selection);
    const event = {
      id: randomUUID(),
      type: "page_viewed" as const,
      studySessionId: session.id,
      timestamp: new Date().toISOString(),
      payload: { page: "reader" as const },
    };
    await repository.ingest(participant.participant.id, condition, [event]);
    await database()
      .prepare(
        "INSERT INTO checkins(id,session_id,mental_demand,created_at) VALUES (?,?,?,?)",
      )
      .run(randomUUID(), session.id, 3, new Date().toISOString());
    await studyRepository.finish(participant, session.id);
    await studyRepository.saveTlx(participant, session.id, {
      mentalDemand: 5,
      physicalDemand: 0,
      temporalDemand: 10,
      performance: 20,
      effort: 5,
      frustration: 0,
    });
    await quizRepository.answer(
      participant,
      session.id,
      [0, 0, 0, 0, 0],
      false,
    );
    const keep = await studyRepository.start(participant, selection);
    expect(await eventExport()).toContain(session.id);
    expect(await responseExport()).toContain(session.id);
    expect((await DELETE(request({ sessionId: session.id }))).status).toBe(200);
    expect(
      await studyRepository.session(participant.participant.id, session.id),
    ).toBeNull();
    for (const table of ["events", "checkins", "study_sessions"])
      expect(
        (await database()
          .prepare(`SELECT COUNT(*) count FROM ${table} WHERE session_id=?`)
          .get(session.id))!.count,
      ).toBe(0);
    await repository.ingest(participant.participant.id, condition, [
      { ...event, id: randomUUID() },
    ]);
    expect(
      (await database()
        .prepare("SELECT COUNT(*) count FROM events WHERE session_id=?")
        .get(session.id))!.count,
    ).toBe(0);
    for (const csv of [
      await sessionExport(),
      await eventExport(),
      await responseExport(),
    ])
      expect(csv).not.toContain(session.id);
    expect(await sessionExport()).toContain(keep.id);
    expect(
      await studyRepository.current(participant.participant.id),
    ).toMatchObject({ id: keep.id, status: "active" });
    expect(
      await repository.document(participant.userId, document.id),
    ).not.toBeNull();
    expect(
      await taskRepository.get(participant.userId, task.id),
    ).not.toBeNull();
    expect((await quizRepository.review(quiz.id)).status).toBe("approved");
    expect(
      (await studyRepository.enrollment(participant.participant.id))!
        .assignedCondition,
    ).toBe(condition);
    expect(
      await database()
        .prepare(
          "SELECT researcher_id,action FROM study_audit WHERE target_id=?",
        )
        .get(session.id),
    ).toEqual({ researcher_id: researcher.userId, action: "session_deleted" });
    expect((await DELETE(request({ sessionId: session.id }))).status).toBe(404);
    await studyRepository.abandon(participant, keep.id);
  },
);

it.each(["active", "assessment", "abandoned"] as const)(
  "deletes a %s session and allows the participant to start again",
  async (status) => {
    const { task, session } = await start("focusflow");
    await changeTaskTimer(participant.userId, task.id, {
      action: "start",
      stepId: task.steps[0]!.id,
      version: null,
    });
    if (status === "assessment")
      await studyRepository.finish(participant, session.id);
    if (status === "abandoned")
      await studyRepository.abandon(participant, session.id);
    expect((await DELETE(request({ sessionId: session.id }))).status).toBe(200);
    expect(
      await studyRepository.current(participant.participant.id),
    ).toBeNull();
    expect((await readTaskTimer(participant.userId))!.state).toBe("paused");
    const next = await studyRepository.start(participant, {
      docId: null,
      taskId: task.id,
    });
    expect(next.id).not.toBe(session.id);
    await studyRepository.abandon(participant, next.id);
  },
);

it("rolls back deletion and timer changes if its audit cannot be saved", async () => {
  const { task, session } = await start("focusflow");
  await changeTaskTimer(participant.userId, task.id, {
    action: "start",
    stepId: task.steps[0]!.id,
    version: null,
  });
  const db = database();
  const original = db.prepare.bind(db);
  const spy = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    if (sql.startsWith("INSERT INTO study_audit"))
      throw new Error("Simulated audit failure");
    return original(sql);
  });
  try {
    expect((await DELETE(request({ sessionId: session.id }))).status).toBe(400);
  } finally {
    spy.mockRestore();
  }
  expect(
    await studyRepository.current(participant.participant.id),
  ).toMatchObject({ id: session.id });
  expect((await readTaskTimer(participant.userId))!.state).toBe("running");
  await studyRepository.abandon(participant, session.id);
});
