import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/study/researcher/users/import/route";
import {
  createUser,
  hashPassword,
  requireIdentity,
  verifyPassword,
} from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
import { HttpError } from "@/lib/server/http";
import { createImportedUsers } from "@/lib/server/user-import";

const db = database();
const password = "a private import passphrase";
function batch() {
  return [2, 3].map((row) => ({
    row,
    displayName: `Imported ${row}`,
    email: `${randomUUID()}@example.test`,
    password,
  }));
}
function request(users: unknown, action = "create", extra = {}) {
  return new Request(
    "http://localhost:3000/api/study/researcher/users/import",
    {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, users, ...extra }),
    },
  );
}
async function grant() {
  const identity = await requireIdentity();
  await db
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(identity.userId, new Date().toISOString());
  return identity;
}
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Importer", null, null)))!,
  );
});

it("requires authentication, same origin and a database-verified researcher role", async () => {
  const users = batch();
  expect((await POST(request(users, "preview"))).status).toBe(403);
  expect(
    (await POST(request(users, "create", { researcher: true }))).status,
  ).toBe(403);
  vi.mocked(requireIdentity).mockRejectedValueOnce(
    new HttpError(401, "Sign in"),
  );
  expect((await POST(request(users))).status).toBe(401);
  await grant();
  const crossOrigin = request(users);
  crossOrigin.headers.set("origin", "https://elsewhere.example");
  expect((await POST(crossOrigin)).status).toBe(403);
  expect(
    await db.prepare("SELECT id FROM users WHERE email=?").get(users[0]!.email),
  ).toBeUndefined();
});

it.each(["focusflow", "baseline"])(
  "previews without writes and creates usable accounts with normal defaults (%s)",
  async (condition) => {
    const researcher = await grant();
    const users = batch();
    const preview = await POST(request(users, "preview"));
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({ count: 2 });
    expect(
      await db
        .prepare("SELECT id FROM users WHERE email=?")
        .get(users[0]!.email),
    ).toBeUndefined();
    vi.stubEnv("DEFAULT_CONDITION", condition);
    try {
      const response = await POST(request(users));
      expect(response.status).toBe(201);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ created: 2 });
      for (const user of users) {
        const account = (await db
          .prepare(
            "SELECT id,display_name,password_hash FROM users WHERE email=?",
          )
          .get(user.email))!;
        expect(account.display_name).toBe(user.displayName);
        expect(account.password_hash).not.toBe(password);
        expect(
          await verifyPassword(password, String(account.password_hash)),
        ).toBe(true);
        const identity = (await repository.identity(String(account.id)))!;
        expect(identity.researcher).toBe(false);
        expect(identity.participant.condition).toBe(condition);
        expect(
          await db
            .prepare(
              "SELECT participant_id FROM study_enrollments WHERE participant_id=?",
            )
            .get(identity.participant.id),
        ).toBeUndefined();
        expect(
          await db
            .prepare("SELECT user_id FROM auth_sessions WHERE user_id=?")
            .get(identity.userId),
        ).toBeUndefined();
      }
      const audit = await db
        .prepare(
          "SELECT action,target_id FROM study_audit WHERE researcher_id=?",
        )
        .all(researcher.userId);
      expect(audit).toEqual([{ action: "users_imported", target_id: null }]);
      expect(JSON.stringify(audit)).not.toContain(password);
      expect(JSON.stringify(audit)).not.toContain(users[0]!.email);
    } finally {
      vi.unstubAllEnvs();
    }
  },
);

it("returns safe row errors and creates nothing for invalid, repeated or existing emails", async () => {
  await grant();
  const users = batch();
  for (const invalid of [
    [{ ...users[0]!, password: "secret" }, users[1]!],
    [users[0]!, { ...users[1]!, email: users[0]!.email.toUpperCase() }],
    [users[0]!, { ...users[1]!, researcher: true }],
    [users[0]!, { ...users[1]!, condition: "baseline" }],
  ]) {
    const response = await POST(request(invalid));
    expect(response.status).toBe(400);
    const result = await response.json();
    expect(result.issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(JSON.stringify(result)).not.toContain(password);
  }
  const existingHash = await hashPassword("existing private passphrase");
  await createUser("Existing", users[1]!.email, existingHash);
  for (const action of ["preview", "create"]) {
    const response = await POST(request(users, action));
    expect(response.status).toBe(400);
    expect((await response.json()).issues).toEqual([
      { row: 3, message: expect.stringContaining("already exists") },
    ]);
  }
  expect(
    await db.prepare("SELECT id FROM users WHERE email=?").get(users[0]!.email),
  ).toBeUndefined();
  expect(
    (
      await db
        .prepare("SELECT password_hash FROM users WHERE email=?")
        .get(users[1]!.email)
    )?.password_hash,
  ).toBe(existingHash);
});

it("rechecks duplicates at creation after a successful preview", async () => {
  await grant();
  const users = batch();
  expect((await POST(request(users, "preview"))).status).toBe(200);
  await createUser("Created after preview", users[1]!.email, null);
  expect((await POST(request(users))).status).toBe(400);
  expect(
    await db.prepare("SELECT id FROM users WHERE email=?").get(users[0]!.email),
  ).toBeUndefined();
});

it("rolls back every account if participant creation fails", async () => {
  const researcher = await grant();
  const users = batch();
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, "prepare").mockImplementation((query) => {
    if (query.startsWith("INSERT INTO participants"))
      throw new Error("Injected insert failure");
    return prepare(query);
  });
  await expect(createImportedUsers(researcher.userId, users)).rejects.toThrow(
    "Injected insert failure",
  );
  spy.mockRestore();
  for (const user of users)
    expect(
      await db.prepare("SELECT id FROM users WHERE email=?").get(user.email),
    ).toBeUndefined();
  expect(
    await db
      .prepare("SELECT id FROM study_audit WHERE researcher_id=?")
      .all(researcher.userId),
  ).toEqual([]);
});

it("allows only one of two concurrent imports of the same emails", async () => {
  const researcher = await grant();
  const users = batch();
  const results = await Promise.allSettled([
    createImportedUsers(researcher.userId, users),
    createImportedUsers(researcher.userId, users),
  ]);
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(
    await db
      .prepare("SELECT id FROM users WHERE email IN (?,?)")
      .all(...users.map((user) => user.email)),
  ).toHaveLength(2);
});

it("bounds request size and rejects flags at the request level", async () => {
  await grant();
  expect(
    (await POST(request(batch(), "create", { condition: "baseline" }))).status,
  ).toBe(400);
  const oversized = request(batch());
  oversized.headers.set("content-length", "200001");
  expect((await POST(oversized)).status).toBe(413);
});
