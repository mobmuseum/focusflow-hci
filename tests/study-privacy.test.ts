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
function enroll() {
  studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    studyRepository.config().version,
  );
  studyRepository.consent(identity, studyRepository.config().version);
  studyRepository.assign(identity.userId, identity.participant.id, "focusflow");
}
beforeEach(() => {
  identity = repository.identity(
    createUser("PRIVATE NAME", `${randomUUID()}@private.example`, null),
  )!;
});
it("records no telemetry without explicit consent/session and rejects forged ownership", () => {
  const event = {
    id: randomUUID(),
    type: "page_viewed" as const,
    timestamp: new Date().toISOString(),
    payload: { page: "reader" as const },
  };
  repository.ingest(identity.participant.id, "focusflow", [event]);
  expect(
    database()
      .prepare("SELECT COUNT(*) count FROM events WHERE participant_id=?")
      .get(identity.participant.id)!.count,
  ).toBe(0);
  enroll();
  const task = taskRepository.create(identity.userId, {
    title: "PRIVATE TASK TITLE",
    source: "manual",
    steps: [{ text: "PRIVATE STEP TEXT", estMinutes: 5 }],
  });
  const session = studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  const scoped = {
    ...event,
    id: randomUUID(),
    studySessionId: session.id,
    timestamp: new Date().toISOString(),
  };
  repository.ingest(identity.participant.id, "focusflow", [scoped]);
  const other = repository.identity(createUser("Other", null, null))!;
  repository.ingest(other.participant.id, "focusflow", [
    { ...scoped, id: randomUUID() },
  ]);
  repository.ingest(identity.participant.id, "baseline", [
    { ...scoped, id: randomUUID() },
  ]);
  expect(
    database()
      .prepare("SELECT COUNT(*) count FROM events WHERE session_id=?")
      .get(session.id)!.count,
  ).toBe(1);
  const exported = sessionExport() + eventExport();
  for (const value of [
    "PRIVATE NAME",
    "PRIVATE TASK TITLE",
    "PRIVATE STEP TEXT",
    "@private.example",
  ])
    expect(exported).not.toContain(value);
  expect(exported).toContain(identity.participant.id);
  studyRepository.finish(identity, session.id);
});
it("withdrawal deletes study records/excerpts, rejects delayed beacons, and preserves personal data", () => {
  enroll();
  const document = createDocument({
    title: "Private reading",
    text: "A personal reading about memory and learning. ".repeat(10),
    format: "paste",
    pageCount: 1,
  });
  repository.saveDocument(identity.userId, document);
  quizRepository.request(identity, document.id);
  const task = taskRepository.create(identity.userId, {
    title: "Personal task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  studyRepository.withdraw(identity);
  repository.ingest(identity.participant.id, "focusflow", [
    {
      id: randomUUID(),
      type: "page_viewed",
      studySessionId: session.id,
      timestamp: new Date().toISOString(),
      payload: { page: "reader" },
    },
  ]);
  expect(
    studyRepository.session(identity.participant.id, session.id),
  ).toBeNull();
  expect(quizRepository.list(identity.participant.id)).toEqual([]);
  expect(repository.document(identity.userId, document.id)).not.toBeNull();
  expect(taskRepository.get(identity.userId, task.id)).not.toBeNull();
  expect(
    studyRepository.enrollment(identity.participant.id)!.withdrawnAt,
  ).toBeTruthy();
});
it("retention cleanup deletes expired study data, not personal library records", () => {
  enroll();
  const document = createDocument({
    title: "Keep",
    text: "Reading text. ".repeat(20),
    format: "paste",
    pageCount: 1,
  });
  repository.saveDocument(identity.userId, document);
  const quiz = quizRepository.request(identity, document.id);
  const expires = studyRepository.enrollment(
    identity.participant.id,
  )!.expiresAt;
  expect(purgeExpiredStudyData(database(), expires + 1)).toBeGreaterThanOrEqual(
    1,
  );
  expect(() => quizRepository.review(quiz.id)).toThrow("not found");
  expect(repository.document(identity.userId, document.id)).not.toBeNull();
  expect(
    studyRepository.enrollment(identity.participant.id)!.consentVersion,
  ).toBe(0);
});
it("honors the consented retain policy until expiry and still removes retained records then", () => {
  studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true, withdrawalAction: "retain" },
    studyRepository.config().version,
  );
  studyRepository.consent(identity, studyRepository.config().version);
  studyRepository.assign(identity.userId, identity.participant.id, "focusflow");
  const task = taskRepository.create(identity.userId, {
    title: "Keep",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  const expires = studyRepository.enrollment(
    identity.participant.id,
  )!.expiresAt;
  studyRepository.withdraw(identity);
  expect(
    studyRepository.session(identity.participant.id, session.id)!.status,
  ).toBe("abandoned");
  expect(sessionExport()).not.toContain(session.id);
  purgeExpiredStudyData(database(), expires + 1);
  expect(
    studyRepository.session(identity.participant.id, session.id),
  ).toBeNull();
});
