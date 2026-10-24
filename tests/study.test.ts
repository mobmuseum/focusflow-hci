import { beforeEach, expect, it } from "vitest";
import { createUser } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { taskRepository } from "@/lib/server/task-repository";
import { database } from "@/lib/server/db";
import {
  consentReady,
  csvRows,
  rawTlx,
  studyConfigSchema,
  tlxSchema,
} from "@/lib/study";
import { isResearcher } from "@/lib/server/study-access";
import type { Identity } from "@/lib/models";
let identity: Identity;
beforeEach(() => {
  identity = repository.identity(createUser("Participant", null, null))!;
  database().prepare("DELETE FROM study_config").run();
});
export const configuredStudy = {
  title: "Test study",
  consentText: "This is synthetic consent text used only in an automated test.",
  researcherContact: "researcher@example.test",
  retentionDays: 90,
  withdrawalPolicy: "Delete study records on withdrawal.",
  withdrawalAction: "delete" as const,
  enrollmentOpen: true,
};
it("does not open incomplete consent and records versioned consent without assigning a condition", () => {
  expect(consentReady(studyConfigSchema.parse({}))).toBe(false);
  expect(() =>
    studyRepository.saveConfig(identity.userId, { enrollmentOpen: true }, 0),
  ).toThrow("Complete the consent");
  const config = studyRepository.saveConfig(
    identity.userId,
    configuredStudy,
    0,
  );
  expect(() => studyRepository.consent(identity, 0)).toThrow("changed");
  studyRepository.consent(identity, config.version);
  expect(studyRepository.enrollment(identity.participant.id)).toMatchObject({
    consentVersion: 1,
    assignedCondition: null,
    withdrawnAt: null,
  });
});
it("keeps each participant in one researcher-assigned condition and locks concurrent sessions", () => {
  studyRepository.saveConfig(identity.userId, configuredStudy, 0);
  studyRepository.consent(identity, 1);
  studyRepository.assign(identity.userId, identity.participant.id, "baseline");
  expect(() =>
    studyRepository.assign(
      identity.userId,
      identity.participant.id,
      "focusflow",
    ),
  ).toThrow("already has a condition");
  const task = taskRepository.create(identity.userId, {
    title: "Task",
    source: "manual",
    steps: [{ text: "Read the brief", estMinutes: 5 }],
  });
  const session = studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  expect(session.condition).toBe("baseline");
  studyRepository.assign(identity.userId, identity.participant.id, "baseline");
  expect(
    studyRepository.session(identity.participant.id, session.id)!.endedAt,
  ).toBeNull();
  expect(() =>
    studyRepository.start(identity, { docId: null, taskId: task.id }),
  ).toThrow("existing session");
  expect(() =>
    studyRepository.saveConfig(identity.userId, configuredStudy, 1),
  ).toThrow("Finish active");
  expect(() =>
    studyRepository.finish(
      repository.identity(createUser("Other", null, null))!,
      session.id,
    ),
  ).toThrow();
  expect(studyRepository.finish(identity, session.id).status).toBe(
    "assessment",
  );
  expect(studyRepository.finish(identity, session.id).status).toBe(
    "assessment",
  );
  studyRepository.saveTlx(identity, session.id, {
    mentalDemand: 0,
    physicalDemand: 0,
    temporalDemand: 0,
    performance: 100,
    effort: 0,
    frustration: 0,
  });
  expect(
    studyRepository.session(identity.participant.id, session.id)!.status,
  ).toBe("completed");
});
it("grants no researcher role from registration and prevents spreadsheet formulas in exports", () => {
  expect(isResearcher(identity.userId)).toBe(false);
  expect(repository.identity(identity.userId)!.researcher).toBe(false);
  const csv = csvRows([
    ["id", "value"],
    ["safe", ' \t=HYPERLINK("evil")'],
    ["abc", 'comma, newline\nquote"'],
  ]);
  expect(csv).toContain('"\' \t=HYPERLINK(""evil"")"');
  expect(csv).toContain('"comma, newline\nquote"""');
});
it("keeps all six Raw TLX ratings, including performance where failure increases workload", () => {
  const ratings = {
    mentalDemand: 10,
    physicalDemand: 20,
    temporalDemand: 30,
    performance: 40,
    effort: 50,
    frustration: 60,
  };
  expect(rawTlx(ratings)).toBe(35);
  expect(tlxSchema.safeParse({ ...ratings, fatigue: 10 }).success).toBe(false);
  expect(tlxSchema.safeParse({ ...ratings, effort: 101 }).success).toBe(false);
  expect(tlxSchema.safeParse({ ...ratings, effort: 1 }).success).toBe(false);
});
it("closes interrupted sessions as incomplete without completing personal steps", () => {
  studyRepository.saveConfig(identity.userId, configuredStudy, 0);
  studyRepository.consent(identity, 1);
  studyRepository.assign(identity.userId, identity.participant.id, "focusflow");
  const task = taskRepository.create(identity.userId, {
    title: "Task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  studyRepository.abandon(identity, session.id);
  expect(studyRepository.current(identity.participant.id)).toBeNull();
  expect(
    studyRepository.session(identity.participant.id, session.id)!.status,
  ).toBe("abandoned");
  expect(
    taskRepository.get(identity.userId, task.id)!.steps[0]!.completed,
  ).toBe(false);
  studyRepository.saveConfig(identity.userId, configuredStudy, 1);
});
