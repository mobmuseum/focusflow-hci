import { beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createUser } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { taskRepository } from "@/lib/server/task-repository";
import { createDocument } from "@/lib/documents";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { eventExport, sessionExport } from "@/lib/server/study-reporting";
import { database } from "@/lib/server/db";
import { purgeExpiredStudyData } from "@/lib/study-retention";
import { courseStudyDraft } from "@/lib/study-consent";
import type { Identity } from "@/lib/models";
let identity: Identity;
async function enroll() {
  await studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(
    identity,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "focusflow",
  );
}
beforeEach(async () => {
  identity = (await repository.identity(
    await createUser("PRIVATE NAME", `${randomUUID()}@private.example`, null),
  ))!;
});
it("records no telemetry without explicit consent/session and rejects forged ownership", async () => {
  const event = {
    id: randomUUID(),
    type: "page_viewed" as const,
    timestamp: new Date().toISOString(),
    payload: { page: "reader" as const },
  };
  await repository.ingest(identity.participant.id, "focusflow", [event]);
  expect(
    (await database()
      .prepare("SELECT COUNT(*) count FROM events WHERE participant_id=?")
      .get(identity.participant.id))!.count,
  ).toBe(0);
  await enroll();
  const task = await taskRepository.create(identity.userId, {
    title: "PRIVATE TASK TITLE",
    source: "manual",
    steps: [{ text: "PRIVATE STEP TEXT", estMinutes: 5 }],
  });
  const session = await studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  const scoped = {
    ...event,
    id: randomUUID(),
    studySessionId: session.id,
    timestamp: new Date().toISOString(),
  };
  await repository.ingest(identity.participant.id, "focusflow", [scoped]);
  const other = (await repository.identity(
    await createUser("Other", null, null),
  ))!;
  await repository.ingest(other.participant.id, "focusflow", [
    { ...scoped, id: randomUUID() },
  ]);
  await repository.ingest(identity.participant.id, "baseline", [
    { ...scoped, id: randomUUID() },
  ]);
  expect(
    (await database()
      .prepare("SELECT COUNT(*) count FROM events WHERE session_id=?")
      .get(session.id))!.count,
  ).toBe(1);
  const exported = (await sessionExport()) + (await eventExport());
  for (const value of [
    "PRIVATE NAME",
    "PRIVATE TASK TITLE",
    "PRIVATE STEP TEXT",
    "@private.example",
  ])
    expect(exported).not.toContain(value);
  expect(exported).toContain(identity.participant.id);
  await studyRepository.finish(identity, session.id);
});
it("withdrawal deletes study records/excerpts, rejects delayed beacons, and preserves personal data", async () => {
  await enroll();
  const document = createDocument({
    title: "Private reading",
    text: "A personal reading about memory and learning. ".repeat(10),
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  await quizRepository.request(identity, document.id);
  const task = await taskRepository.create(identity.userId, {
    title: "Personal task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = await studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  await studyRepository.withdraw(identity);
  await repository.ingest(identity.participant.id, "focusflow", [
    {
      id: randomUUID(),
      type: "page_viewed",
      studySessionId: session.id,
      timestamp: new Date().toISOString(),
      payload: { page: "reader" },
    },
  ]);
  expect(
    await studyRepository.session(identity.participant.id, session.id),
  ).toBeNull();
  expect(await quizRepository.list(identity.participant.id)).toEqual([]);
  expect(
    await repository.document(identity.userId, document.id),
  ).not.toBeNull();
  expect(await taskRepository.get(identity.userId, task.id)).not.toBeNull();
  expect(
    (await studyRepository.enrollment(identity.participant.id))!.withdrawnAt,
  ).toBeTruthy();
});
it("retention cleanup deletes expired study data, not personal library records", async () => {
  await enroll();
  const document = createDocument({
    title: "Keep",
    text: "Reading text. ".repeat(20),
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  const quiz = await quizRepository.request(identity, document.id);
  const expires = (await studyRepository.enrollment(identity.participant.id))!
    .expiresAt;
  expect(
    await purgeExpiredStudyData(database(), expires + 1),
  ).toBeGreaterThanOrEqual(1);
  await expect(
    async () => await quizRepository.review(quiz.id),
  ).rejects.toThrow("not found");
  expect(
    await repository.document(identity.userId, document.id),
  ).not.toBeNull();
  expect(
    (await studyRepository.enrollment(identity.participant.id))!.consentVersion,
  ).toBe(0);
});
it("honors the consented retain policy until expiry and still removes retained records then", async () => {
  await studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true, withdrawalAction: "retain" },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(
    identity,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "focusflow",
  );
  const task = await taskRepository.create(identity.userId, {
    title: "Keep",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = await studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  const expires = (await studyRepository.enrollment(identity.participant.id))!
    .expiresAt;
  await studyRepository.withdraw(identity);
  expect(
    (await studyRepository.session(identity.participant.id, session.id))!
      .status,
  ).toBe("abandoned");
  expect(await sessionExport()).not.toContain(session.id);
  await purgeExpiredStudyData(database(), expires + 1);
  expect(
    await studyRepository.session(identity.participant.id, session.id),
  ).toBeNull();
});
