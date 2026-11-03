import { afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { database } from "@/lib/server/db";
import { openDatabase, postgresQuery } from "@/lib/server/database-driver";
import { createUser } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { purgeExpiredStudyData } from "@/lib/study-retention";

afterEach(() => vi.unstubAllEnvs());

it("does not take a write lock when no study records need expiry cleanup", async () => {
  const transaction = vi.spyOn(database(), "transaction");
  try {
    expect(await purgeExpiredStudyData(database(), 0)).toBe(0);
    expect(transaction).not.toHaveBeenCalled();
  } finally {
    transaction.mockRestore();
  }
});

it("keeps simultaneous reads distinct on the shared database connection", async () => {
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      database().prepare("SELECT CAST(? AS INTEGER) AS value").get(index),
    ),
  );
  expect(results.map((row) => row!.value)).toEqual(
    Array.from({ length: 12 }, (_, index) => index),
  );
});

it("requires a hosted database on Vercel and preserves parameter binding", () => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("VERCEL", "1");
  expect(() => openDatabase()).toThrow("Set DATABASE_URL");
  expect(
    postgresQuery(`SELECT '?' AS "?", 'it''s ?' WHERE id=? AND value=?`),
  ).toBe(`SELECT '?' AS "?", 'it''s ?' WHERE id=$1 AND value=$2`);
});

it("rolls back all writes, including nested repository operations", async () => {
  const id = randomUUID();
  await expect(
    database().transaction(async () => {
      await database()
        .prepare("INSERT INTO users(id,display_name,created_at) VALUES (?,?,?)")
        .run(id, "Transaction test", new Date().toISOString());
      await taskRepository.create(id, {
        title: "Must roll back",
        source: "manual",
        steps: [{ text: "Must roll back", estMinutes: 5 }],
      });
      throw new Error("Rollback test");
    }),
  ).rejects.toThrow("Rollback test");
  expect(
    await database().prepare("SELECT id FROM users WHERE id=?").get(id),
  ).toBeUndefined();
  expect(await taskRepository.list(id)).toEqual([]);
});

it("serializes overlapping mutations so only one revision can succeed", async () => {
  const owner = await createUser("Concurrent edits", null, null);
  const task = await taskRepository.create(owner, {
    title: "Original",
    source: "manual",
    steps: [{ text: "Read", estMinutes: 5 }],
  });
  const results = await Promise.allSettled(
    ["First", "Second"].map((title) =>
      taskRepository.mutate(owner, task.id, {
        action: "rename",
        title,
        version: 0,
        timeZone: "UTC",
      }),
    ),
  );
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(
    1,
  );
  expect((await taskRepository.get(owner, task.id))?.version).toBe(1);
});

it.skipIf(!process.env.DATABASE_URL)(
  "denies all browser roles access to app tables",
  async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const table of [
        "users",
        "study_withdrawals",
        "study_quiz_library",
      ]) {
        await expect(
          database().transaction(async () => {
            // Role names are constants; no user input is interpolated.
            await database().prepare(`SET LOCAL ROLE ${role}`).run();
            await database().prepare(`SELECT * FROM ${table}`).all();
          }),
        ).rejects.toThrow("permission denied");
      }
    }
  },
);
