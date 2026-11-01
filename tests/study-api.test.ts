import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { GET } from "@/app/api/study/route";
import { PATCH } from "@/app/api/study/config/route";
import { POST as consent } from "@/app/api/study/consent/route";
import { POST as assign } from "@/app/api/study/assign/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { repository } from "@/lib/server/repository";
function request(path: string, body: unknown, method = "POST") {
  return new Request(`http://localhost:3000/api/study/${path}`, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
beforeEach(async () => {
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Participant", null, null)))!,
  );
});
it("denies researcher configuration and assignment to participants, regardless of body flags", async () => {
  expect((await GET()).status).toBe(200);
  expect(
    (await PATCH(request("config", { version: 0, config: {} }, "PATCH")))
      .status,
  ).toBe(403);
  expect(
    (
      await assign(
        request("assign", { researcher: true, condition: "focusflow" }),
      )
    ).status,
  ).toBe(403);
});
it("requires explicit consent and a server-side researcher role", async () => {
  expect(
    (await consent(request("consent", { version: 0, agreed: false }))).status,
  ).toBe(400);
  const identity = await requireIdentity();
  await database()
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(identity.userId, new Date().toISOString());
  const status = await (await GET()).json();
  expect(status.researcher).toBe(true);
  expect(
    (
      await PATCH(
        request(
          "config",
          { version: status.config.version, config: { enrollmentOpen: true } },
          "PATCH",
        ),
      )
    ).status,
  ).toBe(400);
});
