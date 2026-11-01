import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/summarize/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { createDocument } from "@/lib/documents";
import { database } from "@/lib/server/db";
import type { ReadingAnchor } from "@/lib/recovery";
const provider = vi.fn<typeof fetch>();
const summary = {
  takeaways: ["A first idea about memory.", "An observation about effort."],
};
let anchor: ReadingAnchor;
function providerResponse(value: unknown = summary, finishReason = "STOP") {
  return Response.json({
    candidates: [
      { content: { parts: [{ text: JSON.stringify(value) }] }, finishReason },
    ],
    usageMetadata: {
      promptTokenCount: 10,
      candidatesTokenCount: 20,
      totalTokenCount: 30,
    },
  });
}
function request(value: unknown = anchor) {
  return new Request("http://localhost:3000/api/summarize", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(value),
  });
}
beforeEach(async () => {
  provider.mockReset().mockImplementation(async () => providerResponse());
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  const identity = (await repository.identity(
    await createUser("Reader", null, null),
  ))!;
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  const document = createDocument({
    text: "A first idea about memory. An observation about effort.\n\nUnseen material must stay out.",
    title: "Private",
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  anchor = {
    docId: document.id,
    paragraphIndex: 0,
    sentenceIndex: 0,
    granularity: "sentence",
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("generates validated takeaways from owned prior content, caches by model and position, and stores no excerpt", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ summary, cached: false });
  const sent = JSON.stringify(
    JSON.parse(String(provider.mock.calls[0]![1]?.body)),
  );
  expect(sent).toContain("A first idea about memory.");
  expect(sent).not.toContain("An observation about effort.");
  expect(sent).not.toContain("Unseen material");
  expect((await (await POST(request())).json()).cached).toBe(true);
  expect(provider).toHaveBeenCalledTimes(1);
  anchor.sentenceIndex = 1;
  expect((await (await POST(request())).json()).cached).toBe(false);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "another-model");
  expect((await (await POST(request())).json()).cached).toBe(false);
  const row = (await database()
    .prepare("SELECT content FROM summaries WHERE user_id=? LIMIT 1")
    .get((await requireIdentity()).userId))!;
  expect(JSON.parse(String(row.content))).toEqual(summary);
});
it("rejects baseline, foreign documents and invalid positions before calling Google", async () => {
  const identity = await requireIdentity();
  vi.mocked(requireIdentity).mockResolvedValue({
    ...identity,
    participant: { ...identity.participant, condition: "baseline" },
  });
  expect((await POST(request())).status).toBe(403);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(await createUser("Other", null, null)))!,
  );
  expect((await POST(request())).status).toBe(404);
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  expect((await POST(request({ ...anchor, paragraphIndex: 999 }))).status).toBe(
    400,
  );
  expect((await POST(request({ ...anchor, text: "injected" }))).status).toBe(
    400,
  );
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
  expect((await POST(request())).status).toBe(503);
  expect(provider).not.toHaveBeenCalled();
});
it("rejects malformed and truncated output, sanitizes provider failures and never caches failure", async () => {
  provider.mockResolvedValueOnce(providerResponse({ takeaways: ["Only one"] }));
  expect((await POST(request())).status).toBe(503);
  provider.mockResolvedValueOnce(providerResponse(summary, "MAX_TOKENS"));
  expect((await POST(request())).status).toBe(503);
  provider.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          code: 429,
          message: "private content and key",
          status: "RESOURCE_EXHAUSTED",
        },
      },
      { status: 429 },
    ),
  );
  const failed = await POST(request());
  expect(failed.status).toBe(429);
  expect(await failed.text()).not.toContain("private content and key");
  expect((await (await POST(request())).json()).cached).toBe(false);
});
it("rate limits cached requests as well", async () => {
  for (let index = 0; index < 5; index++)
    expect((await POST(request())).status).toBe(200);
  const limited = await POST(request());
  expect(limited.status).toBe(429);
  expect(limited.headers.has("Retry-After")).toBe(true);
  expect(provider).toHaveBeenCalledTimes(1);
});
