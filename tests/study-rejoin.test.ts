import { beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createUser } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { database } from "@/lib/server/db";
import { studyRepository } from "@/lib/server/study-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { taskRepository } from "@/lib/server/task-repository";
import {
  eventExport,
  responseExport,
  sessionExport,
} from "@/lib/server/study-reporting";
import { createDocument } from "@/lib/documents";
import { courseStudyDraft } from "@/lib/study-consent";
import { purgeExpiredStudyData } from "@/lib/study-retention";
import type { Identity } from "@/lib/models";

let identity: Identity;
let version: number;
beforeEach(async () => {
  identity = (await repository.identity(
    await createUser("Returning participant", null, null),
  ))!;
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: true },
      (await studyRepository.config()).version,
    )
  ).version;
});
async function withdrawals() {
  return database()
    .prepare(
      "SELECT withdrawn_at FROM study_withdrawals WHERE participant_id=?",
    )
    .all(identity.participant.id);
}
async function task() {
  return taskRepository.create(identity.userId, {
    title: "Personal task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
}

it.each(["baseline", "focusflow"] as const)(
  "rejoins in %s with fresh consent and assignment, preserving withdrawal history and personal data",
  async (condition) => {
    await studyRepository.consent(identity, version);
    await studyRepository.assign(
      identity.userId,
      identity.participant.id,
      condition,
    );
    const document = createDocument({
      title: "Keep reading",
      text: "A private reading about memory and learning. ".repeat(10),
      format: "paste",
      pageCount: 1,
    });
    await repository.saveDocument(identity.userId, document);
    await quizRepository.request(identity, document.id);
    const personalTask = await task();
    const previous = await studyRepository.start(identity, {
      docId: null,
      taskId: personalTask.id,
    });
    await studyRepository.withdraw(identity);
    const marker = (await studyRepository.enrollment(identity.participant.id))!
      .withdrawnAt;
    await studyRepository.withdraw(identity); // A retry must preserve the original withdrawal.
    expect(await withdrawals()).toEqual([{ withdrawn_at: marker }]);
    await expect(studyRepository.consent(identity, version)).rejects.toThrow(
      "fresh consent",
    );

    const results = await Promise.allSettled([
      studyRepository.consent(identity, version, "rejoin"),
      studyRepository.consent(identity, version, "rejoin"),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const status = await studyRepository.status(identity);
    expect(status.participantId).toBe(identity.participant.id);
    expect(status.enrollment).toMatchObject({
      withdrawnAt: null,
      consentVersion: version,
      assignedCondition: null,
    });
    expect(status.enrollment!.expiresAt).toBeGreaterThan(
      Date.now() + 89 * 86400000,
    );
    expect(status.receipt?.version).toBe(version);
    expect(status.session).toBeNull();
    expect(await withdrawals()).toEqual([{ withdrawn_at: marker }]);
    expect(
      await studyRepository.session(identity.participant.id, previous.id),
    ).toBeNull();
    expect(await quizRepository.list(identity.participant.id)).toEqual([]);
    expect(
      await repository.document(identity.userId, document.id),
    ).not.toBeNull();
    expect(
      await taskRepository.get(identity.userId, personalTask.id),
    ).not.toBeNull();
    await expect(
      studyRepository.start(identity, { docId: null, taskId: personalTask.id }),
    ).rejects.toThrow("assign your condition");
    await studyRepository.assign(
      identity.userId,
      identity.participant.id,
      condition,
    );
    const next = await studyRepository.start(identity, {
      docId: null,
      taskId: personalTask.id,
    });
    expect(next.id).not.toBe(previous.id);
    expect(next.condition).toBe(condition);
    await studyRepository.withdraw(identity);
    expect(await withdrawals()).toHaveLength(2);
  },
);

it("requires an existing withdrawal, open enrollment and the current consent version", async () => {
  await expect(
    studyRepository.consent(identity, version, "rejoin"),
  ).rejects.toThrow("Only a withdrawn");
  await studyRepository.consent(identity, version);
  await expect(
    studyRepository.consent(identity, version, "rejoin"),
  ).rejects.toThrow("Only a withdrawn");
  await studyRepository.withdraw(identity);
  const marker = (await studyRepository.enrollment(identity.participant.id))!
    .withdrawnAt;
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: false },
      version,
    )
  ).version;
  await expect(
    studyRepository.consent(identity, version, "rejoin"),
  ).rejects.toThrow("enrollment is closed");
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: true },
      version,
    )
  ).version;
  await expect(
    studyRepository.consent(identity, version - 1, "rejoin"),
  ).rejects.toThrow("changed");
  expect(
    (await studyRepository.enrollment(identity.participant.id))!.withdrawnAt,
  ).toBe(marker);
  expect(await withdrawals()).toHaveLength(1);
  await studyRepository.consent(identity, version, "rejoin");
  expect((await studyRepository.status(identity)).receipt?.version).toBe(
    version,
  );
});

it("keeps retained sessions excluded, rejects their delayed events, and honors their original expiry after rejoining", async () => {
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: true, withdrawalAction: "retain" },
      version,
    )
  ).version;
  await studyRepository.consent(identity, version);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  const personalTask = await task();
  const previous = await studyRepository.start(identity, {
    docId: null,
    taskId: personalTask.id,
  });
  const expires = Date.now() + 10000;
  await database()
    .prepare(
      "UPDATE study_sessions SET expires_at=?,quiz_id=? WHERE session_id=?",
    )
    .run(expires, randomUUID(), previous.id);
  const event = {
    id: randomUUID(),
    type: "page_viewed" as const,
    studySessionId: previous.id,
    timestamp: new Date().toISOString(),
    payload: { page: "reader" as const },
  };
  await repository.ingest(identity.participant.id, "baseline", [event]);
  await studyRepository.withdraw(identity);
  await studyRepository.withdraw(identity); // Retain policy must also survive withdrawal retries.
  expect(
    await studyRepository.session(identity.participant.id, previous.id),
  ).not.toBeNull();
  await studyRepository.consent(identity, version, "rejoin");
  await repository.ingest(identity.participant.id, "baseline", [
    { ...event, id: randomUUID() },
  ]);
  expect(
    (await database()
      .prepare("SELECT COUNT(*) count FROM events WHERE session_id=?")
      .get(previous.id))!.count,
  ).toBe(1);
  for (const csv of [
    await sessionExport(),
    await eventExport(),
    await responseExport(),
  ])
    expect(csv).not.toContain(previous.id);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  const next = await studyRepository.start(identity, {
    docId: null,
    taskId: personalTask.id,
  });
  expect(await sessionExport()).toContain(next.id);
  await purgeExpiredStudyData(database(), expires + 1);
  expect(
    await studyRepository.session(identity.participant.id, previous.id),
  ).toBeNull();
  expect(
    await studyRepository.session(identity.participant.id, next.id),
  ).not.toBeNull();
  expect(
    (await studyRepository.enrollment(identity.participant.id))!.consentVersion,
  ).toBe(version);
  expect(await withdrawals()).toHaveLength(1);
  await studyRepository.withdraw(identity);
});

it("keeps earlier retained records on their own schedule when the new period expires or deletes on withdrawal", async () => {
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: true, withdrawalAction: "retain" },
      version,
    )
  ).version;
  await studyRepository.consent(identity, version);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  const personalTask = await task();
  const previous = await studyRepository.start(identity, {
    docId: null,
    taskId: personalTask.id,
  });
  await studyRepository.withdraw(identity);
  version = (
    await studyRepository.saveConfig(
      identity.userId,
      { ...courseStudyDraft, enrollmentOpen: true, retentionDays: 1 },
      version,
    )
  ).version;
  await studyRepository.consent(identity, version, "rejoin");
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  const next = await studyRepository.start(identity, {
    docId: null,
    taskId: personalTask.id,
  });
  await purgeExpiredStudyData(database(), Date.now() + 2 * 86400000);
  expect(
    await studyRepository.session(identity.participant.id, previous.id),
  ).not.toBeNull();
  expect(
    await studyRepository.session(identity.participant.id, next.id),
  ).toBeNull();
  await studyRepository.consent(identity, version);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  const final = await studyRepository.start(identity, {
    docId: null,
    taskId: personalTask.id,
  });
  await studyRepository.withdraw(identity);
  expect(
    await studyRepository.session(identity.participant.id, previous.id),
  ).not.toBeNull();
  expect(
    await studyRepository.session(identity.participant.id, final.id),
  ).toBeNull();
  expect(await withdrawals()).toHaveLength(2);
});
