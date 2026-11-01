import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  streamText: vi.fn(),
}));
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { streamText } from "ai";
import { POST } from "@/app/api/simplify/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { createDocument } from "@/lib/documents";

function request(docId: string, selection = "A complex passage.") {
  return new Request("http://localhost:3000/api/simplify", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ docId, selection }),
  });
}
let userId: string;
let docId: string;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "unit-test-only");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  userId = await createUser("Test reader", null, null);
  const identity = (await repository.identity(userId))!;
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  const document = createDocument({
    title: "Test",
    text: "A complex passage. Additional context.",
    format: "paste",
    pageCount: 1,
  });
  docId = document.id;
  await repository.saveDocument(userId, document);
  vi.mocked(streamText).mockReturnValue({
    finishReason: Promise.resolve("stop"),
    textStream: (async function* () {
      yield "A clear ";
      yield "explanation.";
    })(),
  } as unknown as ReturnType<typeof streamText>);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
describe("simplification API boundaries", () => {
  it("streams and caches a complete response", async () => {
    const first = await POST(request(docId));
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("A clear explanation.");
    const second = await POST(request(docId));
    expect(second.headers.get("X-Simplify-Cache")).toBe("hit");
    expect(await second.text()).toBe("A clear explanation.");
    expect(streamText).toHaveBeenCalledTimes(1);
  });
  it("blocks baseline before calling the provider", async () => {
    vi.mocked(requireIdentity).mockResolvedValue({
      ...(await repository.identity(userId))!,
      participant: {
        id: (await repository.identity(userId))!.participant.id,
        condition: "baseline",
      },
    });
    expect((await POST(request(docId))).status).toBe(403);
    expect(streamText).not.toHaveBeenCalled();
  });
  it("rejects another user's document and fabricated selections", async () => {
    const other = await createUser("Another reader", null, null);
    vi.mocked(requireIdentity).mockResolvedValue(
      (await repository.identity(other))!,
    );
    expect((await POST(request(docId))).status).toBe(404);
    vi.mocked(requireIdentity).mockResolvedValue(
      (await repository.identity(userId))!,
    );
    expect((await POST(request(docId, "Not in the document"))).status).toBe(
      400,
    );
    expect(streamText).not.toHaveBeenCalled();
  });
  it("reports missing credentials without inventing AI output", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    expect((await POST(request(docId))).status).toBe(503);
    expect(streamText).not.toHaveBeenCalled();
  });
  it("limits a user even when responses are cached", async () => {
    for (let i = 0; i < 10; i++) {
      const response = await POST(request(docId));
      expect(response.status).toBe(200);
      await response.text();
    }
    expect((await POST(request(docId))).status).toBe(429);
  });
  it("does not cache incomplete provider output", async () => {
    vi.mocked(streamText).mockReturnValue({
      finishReason: Promise.resolve("stop"),
      textStream: (async function* () {
        yield "Partial";
        throw new Error("provider failure");
      })(),
    } as unknown as ReturnType<typeof streamText>);
    const response = await POST(request(docId));
    await expect(response.text()).rejects.toThrow();
    vi.mocked(streamText).mockReturnValue({
      finishReason: Promise.resolve("stop"),
      textStream: (async function* () {
        yield "Complete";
      })(),
    } as unknown as ReturnType<typeof streamText>);
    const retry = await POST(request(docId));
    expect(retry.headers.get("X-Simplify-Cache")).toBe("miss");
    expect(await retry.text()).toBe("Complete");
  });
  it("does not cache responses truncated by the model output limit", async () => {
    vi.mocked(streamText).mockReturnValue({
      finishReason: Promise.resolve("length"),
      textStream: (async function* () {
        yield "A sentence cut off";
      })(),
    } as unknown as ReturnType<typeof streamText>);
    const response = await POST(request(docId));
    await expect(response.text()).rejects.toThrow();
    vi.mocked(streamText).mockReturnValue({
      finishReason: Promise.resolve("stop"),
      textStream: (async function* () {
        yield "A complete sentence.";
      })(),
    } as unknown as ReturnType<typeof streamText>);
    const retry = await POST(request(docId));
    expect(retry.headers.get("X-Simplify-Cache")).toBe("miss");
    expect(await retry.text()).toBe("A complete sentence.");
  });
});
