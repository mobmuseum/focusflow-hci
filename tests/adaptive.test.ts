import { expect, it } from "vitest";
import {
  advancePacing,
  recommendDensity,
  adaptivePreferencesSchema,
  checkinSchema,
} from "@/lib/adaptive-engine";
import { adaptiveRepository } from "@/lib/server/adaptive-repository";
import { createUser } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { database } from "@/lib/server/db";
const steady = { idleSeconds: 0, tabBlurs: 0, scrollReversals: 0 };
it("uses explicit workload rules before ambiguous behavior signals", () => {
  expect(recommendDensity(steady).density).toBe("full");
  expect(recommendDensity(steady, { mentalDemand: 5 }).density).toBe("minimal");
  expect(recommendDensity(steady, { mentalDemand: 4, effort: 4 }).density).toBe(
    "minimal",
  );
  expect(recommendDensity(steady, { effort: 3 }).density).toBe("reduced");
  expect(recommendDensity(steady, { effort: 2 }).density).toBe("full");
  expect(
    recommendDensity({ ...steady, idleSeconds: 120 }, { effort: 1 }).reason,
  ).toBe("idle");
  expect(recommendDensity({ ...steady, tabBlurs: 3 }).reason).toBe("switching");
  expect(recommendDensity({ ...steady, scrollReversals: 6 }).reason).toBe(
    "reversals",
  );
  expect(recommendDensity({ ...steady, scrollReversals: 5 }).density).toBe(
    "full",
  );
});
it("does not count hidden or idle time, and uses elapsed timestamps", () => {
  const initial = { lastTick: 1000, checkinMs: 0, focusMs: 0 };
  const first = advancePacing(initial, 61000, 1000, true);
  expect(first.focusMs).toBe(60000);
  const idle = advancePacing(first, 601000, 1000, true);
  expect(idle.focusMs).toBe(120000);
  const hidden = advancePacing(idle, 661000, 601000, false);
  expect(hidden.focusMs).toBe(120000);
  expect(advancePacing(hidden, 671000, 661000, true).focusMs).toBe(130000);
});
it("validates light check-ins and saves them to the correct participant session", async () => {
  expect(checkinSchema.safeParse({}).success).toBe(false);
  expect(checkinSchema.safeParse({ effort: 6 }).success).toBe(false);
  expect(
    checkinSchema.safeParse({ mentalDemand: 1, effort: 2, fatigue: 3 }).success,
  ).toBe(false);
  const owner = await createUser("Owner", null, null);
  const other = await createUser("Other", null, null);
  const preferences = adaptivePreferencesSchema.parse({
    mode: "automatic",
    density: "reduced",
  });
  await adaptiveRepository.savePreferences(owner, preferences);
  expect(await adaptiveRepository.preferences(owner)).toEqual(preferences);
  expect((await adaptiveRepository.preferences(other)).mode).toBe("manual");
  const id = await adaptiveRepository.checkin(
    (await repository.identity(owner))!,
    {
      mentalDemand: 4,
      effort: 5,
    },
  );
  const row = await database()
    .prepare(
      "SELECT c.mental_demand, c.effort, c.frustration, s.participant_id FROM checkins c JOIN sessions s ON c.session_id=s.id WHERE c.id=?",
    )
    .get(id);
  expect(row).toMatchObject({
    mental_demand: 4,
    effort: 5,
    frustration: null,
    participant_id: (await repository.identity(owner))!.participant.id,
  });
});
