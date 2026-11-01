import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/study-cleanup/route";

afterEach(() => vi.unstubAllEnvs());

it("requires the configured cron secret before accessing study records", async () => {
  vi.stubEnv("CRON_SECRET", "");
  expect(
    (await GET(new Request("https://focusflow.example/api/cron/study-cleanup")))
      .status,
  ).toBe(401);
  vi.stubEnv("CRON_SECRET", "test-secret-that-is-only-used-in-tests");
  for (const token of [
    "",
    "Bearer invalid",
    "Bearer test-secret-that-is-only-used-in-testX",
  ]) {
    expect(
      (
        await GET(
          new Request("https://focusflow.example/api/cron/study-cleanup", {
            headers: { authorization: token },
          }),
        )
      ).status,
    ).toBe(401);
  }
});

it("runs authorized cleanup and returns counts without private data", async () => {
  vi.stubEnv("CRON_SECRET", "test-secret-that-is-only-used-in-tests");
  const response = await GET(
    new Request("https://focusflow.example/api/cron/study-cleanup", {
      headers: {
        authorization: "Bearer test-secret-that-is-only-used-in-tests",
      },
    }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ cleaned: 0 });
});
