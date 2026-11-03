import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { GET, PATCH } from "@/app/api/adaptive/route";
import { POST } from "@/app/api/checkins/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { defaultAdaptivePreferences } from "@/lib/adaptive-engine";
function request(
  path: string,
  body: unknown,
  method = "POST",
  origin = "http://localhost:3000",
) {
  return new Request(`http://localhost:3000/api/${path}`, {
    method,
    headers: {
      origin,
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
beforeEach(async () => {
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Reader", null, null)))!,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});
it("persists only validated preferences for the signed-in user and rejects cross-origin writes", async () => {
  expect(
    await (await GET(new Request("http://localhost:3000/api/adaptive"))).json(),
  ).toEqual({
    preferences: defaultAdaptivePreferences,
  });
  expect(
    (
      await PATCH(
        request(
          "adaptive",
          { ...defaultAdaptivePreferences, mode: "automatic" },
          "PATCH",
        ),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await (
        await GET(new Request("http://localhost:3000/api/adaptive"))
      ).json()
    ).preferences.mode,
  ).toBe("automatic");
  expect(
    (await PATCH(request("adaptive", { checkinMinutes: 0 }, "PATCH"))).status,
  ).toBe(400);
  expect(
    (await PATCH(request("adaptive", {}, "PATCH", "https://elsewhere.test")))
      .status,
  ).toBe(403);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(
      await createUser("Another reader", null, null),
    ))!,
  );
  expect(
    (
      await (
        await GET(new Request("http://localhost:3000/api/adaptive"))
      ).json()
    ).preferences.mode,
  ).toBe("manual");
});
it("denies every new aid for baseline before saving anything", async () => {
  const identity = await requireIdentity();
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  expect(
    (await GET(new Request("http://localhost:3000/api/adaptive"))).status,
  ).toBe(403);
  expect(
    (await PATCH(request("adaptive", defaultAdaptivePreferences, "PATCH")))
      .status,
  ).toBe(403);
  expect((await POST(request("checkins", { effort: 5 }))).status).toBe(403);
});
it("accepts one or two workload ratings and rejects arbitrary text or out-of-range scores", async () => {
  expect(
    (await POST(request("checkins", { effort: 5, mentalDemand: 4 }))).status,
  ).toBe(200);
  expect((await POST(request("checkins", { effort: 0 }))).status).toBe(400);
  expect(
    (await POST(request("checkins", { effort: 3, text: "private" }))).status,
  ).toBe(400);
});
