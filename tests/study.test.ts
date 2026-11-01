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
beforeEach(async () => {
  identity = (await repository.identity(
    await createUser("Participant", null, null),
  ))!;
  await database().prepare("DELETE FROM study_config").run();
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
it("does not open incomplete consent and records versioned consent without assigning a condition", async () => {
  expect(consentReady(studyConfigSchema.parse({}))).toBe(false);
  await expect(
    async () =>
      await studyRepository.saveConfig(
        identity.userId,
        { enrollmentOpen: true },
        0,
      ),
  ).rejects.toThrow("Complete the consent");
  const config = await studyRepository.saveConfig(
    identity.userId,
    configuredStudy,
    0,
  );
  await expect(
    async () => await studyRepository.consent(identity, 0),
  ).rejects.toThrow("changed");
  await studyRepository.consent(identity, config.version);
  expect(
    await studyRepository.enrollment(identity.participant.id),
  ).toMatchObject({
    consentVersion: 1,
    assignedCondition: null,
    withdrawnAt: null,
  });
});
it("keeps each participant in one researcher-assigned condition and locks concurrent sessions", async () => {
  await studyRepository.saveConfig(identity.userId, configuredStudy, 0);
  await studyRepository.consent(identity, 1);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  await expect(
    async () =>
      await studyRepository.assign(
        identity.userId,
        identity.participant.id,
        "focusflow",
      ),
  ).rejects.toThrow("already has a condition");
  const task = await taskRepository.create(identity.userId, {
    title: "Task",
    source: "manual",
    steps: [{ text: "Read the brief", estMinutes: 5 }],
  });
  const session = await studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  expect(session.condition).toBe("baseline");
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
  expect(
    (await studyRepository.session(identity.participant.id, session.id))!
      .endedAt,
  ).toBeNull();
  await expect(
    async () =>
      await studyRepository.start(identity, { docId: null, taskId: task.id }),
  ).rejects.toThrow("existing session");
  await expect(
    async () =>
      await studyRepository.saveConfig(identity.userId, configuredStudy, 1),
  ).rejects.toThrow("Finish active");
  await expect(
    async () =>
      await studyRepository.finish(
        (await repository.identity(await createUser("Other", null, null)))!,
        session.id,
      ),
  ).rejects.toThrow();
  expect((await studyRepository.finish(identity, session.id)).status).toBe(
    "assessment",
  );
  expect((await studyRepository.finish(identity, session.id)).status).toBe(
    "assessment",
  );
  await studyRepository.saveTlx(identity, session.id, {
    mentalDemand: 0,
    physicalDemand: 0,
    temporalDemand: 0,
    performance: 100,
    effort: 0,
    frustration: 0,
  });
  expect(
    (await studyRepository.session(identity.participant.id, session.id))!
      .status,
  ).toBe("completed");
});
it("grants no researcher role from registration and prevents spreadsheet formulas in exports", async () => {
  expect(await isResearcher(identity.userId)).toBe(false);
  expect((await repository.identity(identity.userId))!.researcher).toBe(false);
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
it("closes interrupted sessions as incomplete without completing personal steps", async () => {
  await studyRepository.saveConfig(identity.userId, configuredStudy, 0);
  await studyRepository.consent(identity, 1);
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "focusflow",
  );
  const task = await taskRepository.create(identity.userId, {
    title: "Task",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const session = await studyRepository.start(identity, {
    docId: null,
    taskId: task.id,
  });
  await studyRepository.abandon(identity, session.id);
  expect(await studyRepository.current(identity.participant.id)).toBeNull();
  expect(
    (await studyRepository.session(identity.participant.id, session.id))!
      .status,
  ).toBe("abandoned");
  expect(
    (await taskRepository.get(identity.userId, task.id))!.steps[0]!.completed,
  ).toBe(false);
  await studyRepository.saveConfig(identity.userId, configuredStudy, 1);
});
