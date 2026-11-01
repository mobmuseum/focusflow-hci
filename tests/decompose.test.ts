import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/decompose/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
const provider = vi.fn<typeof fetch>();
const plan = {
  title: "Essay plan",
  steps: Array.from({ length: 5 }, (_, index) => ({
    text: `Work on requirement ${index + 1}`,
    estMinutes: 10,
  })),
};
function providerResponse(value: unknown = plan, finishReason = "STOP") {
  return Response.json({
    candidates: [
      { content: { parts: [{ text: JSON.stringify(value) }] }, finishReason },
    ],
    usageMetadata: {
      promptTokenCount: 15,
      candidatesTokenCount: 30,
      totalTokenCount: 45,
    },
  });
}
function request(
  brief = "Write an essay evaluating three theories of attention.",
) {
  return new Request("http://localhost:3000/api/decompose", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ brief }),
  });
}
beforeEach(async () => {
  provider.mockReset().mockImplementation(async () => providerResponse());
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Planner", null, null)))!,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("validates real Google structured output and caches it per user/model", async () => {
  const first = await POST(request());
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ plan, cached: false });
  expect(String(provider.mock.calls[0]![0])).toContain(
    "gemini-3.5-flash-lite:generateContent",
  );
  const body = JSON.parse(String(provider.mock.calls[0]![1]?.body));
  expect(body.generationConfig.responseMimeType).toBe("application/json");
  expect((await (await POST(request())).json()).cached).toBe(true);
  expect(provider).toHaveBeenCalledTimes(1);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(
      await createUser("Another planner", null, null),
    ))!,
  );
  expect((await (await POST(request())).json()).cached).toBe(false);
  expect(provider).toHaveBeenCalledTimes(2);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "gemini-3.1-flash-lite");
  expect((await (await POST(request())).json()).cached).toBe(false);
  expect(provider).toHaveBeenCalledTimes(3);
});
it("blocks baseline, invalid briefs and missing credentials before generation", async () => {
  const identity = await requireIdentity();
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  expect((await POST(request())).status).toBe(403);
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  expect((await POST(request("short"))).status).toBe(400);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
  expect((await POST(request())).status).toBe(503);
  expect(provider).not.toHaveBeenCalled();
});
it.each([
  { ...plan, steps: [{ text: "Too short", estMinutes: 10 }] },
  { ...plan, steps: plan.steps.map((step) => ({ ...step, estMinutes: 90 })) },
])(
  "rejects invalid generated plans and does not cache them",
  async (invalid) => {
    provider.mockResolvedValueOnce(providerResponse(invalid));
    expect((await POST(request())).status).toBe(503);
    expect((await (await POST(request())).json()).cached).toBe(false);
    expect(provider).toHaveBeenCalledTimes(2);
  },
);
it("rejects truncated output and hides quota-error content without retrying", async () => {
  provider.mockResolvedValueOnce(providerResponse(plan, "MAX_TOKENS"));
  expect((await POST(request())).status).toBe(503);
  provider.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          code: 429,
          message: "private brief and key",
          status: "RESOURCE_EXHAUSTED",
        },
      },
      { status: 429 },
    ),
  );
  const response = await POST(request());
  expect(response.status).toBe(429);
  expect(await response.text()).not.toContain("private brief and key");
  expect(provider).toHaveBeenCalledTimes(2);
});
it("rate limits cached requests too", async () => {
  for (let index = 0; index < 5; index++)
    expect((await POST(request())).status).toBe(200);
  const limited = await POST(request());
  expect(limited.status).toBe(429);
  expect(limited.headers.has("Retry-After")).toBe(true);
  expect(provider).toHaveBeenCalledTimes(1);
});
