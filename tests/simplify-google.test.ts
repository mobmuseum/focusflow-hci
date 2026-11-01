import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/simplify/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { createDocument } from "@/lib/documents";

const googleFetch = vi.fn<typeof fetch>();
let docId: string;
function request() {
  return new Request("http://localhost:3000/api/simplify", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ docId, selection: "A complex passage." }),
  });
}
function googleStream() {
  const chunks = [
    { candidates: [{ content: { parts: [{ text: "A clear " }] } }] },
    {
      candidates: [
        {
          content: { parts: [{ text: "explanation." }] },
          finishReason: "STOP",
        },
      ],
    },
  ];
  return new Response(
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
beforeEach(async () => {
  googleFetch.mockReset().mockImplementation(async () => googleStream());
  vi.stubGlobal("fetch", googleFetch);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-google-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  const userId = await createUser("Google test reader", null, null);
  vi.mocked(requireIdentity).mockResolvedValue(
    (await repository.identity(userId))!,
  );
  const document = createDocument({
    title: "Test",
    text: "A complex passage. Additional context.",
    format: "paste",
    pageCount: 1,
  });
  docId = document.id;
  await repository.saveDocument(userId, document);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("streams through the real Google adapter with a server-side key and model-scoped caching", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("A clear explanation.");
  const [url, init] = googleFetch.mock.calls[0]!;
  expect(String(url)).toBe(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse",
  );
  expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(
    "test-google-key",
  );
  const body = JSON.parse(String(init?.body));
  expect(body.generationConfig.thinkingConfig.thinkingLevel).toBe("low");
  expect(body.contents[0].parts[0].text).toContain("Additional context.");
  expect(JSON.stringify([...response.headers])).not.toContain(
    "test-google-key",
  );
  const cached = await POST(request());
  expect(cached.headers.get("X-Simplify-Cache")).toBe("hit");
  expect(await cached.text()).toBe("A clear explanation.");
  expect(googleFetch).toHaveBeenCalledTimes(1);

  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "gemini-3.1-flash-lite");
  const changed = await POST(request());
  expect(changed.headers.get("X-Simplify-Cache")).toBe("miss");
  expect(await changed.text()).toBe("A clear explanation.");
  expect(String(googleFetch.mock.calls[1]![0])).toContain(
    "/models/gemini-3.1-flash-lite:",
  );
});

it.each([400, 403, 429, 503])(
  "handles a Google %i error without exposing provider content or caching it",
  async (status) => {
    googleFetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: status,
            message: "private-provider-content",
            status: "ERROR",
          },
        },
        { status },
      ),
    );
    const response = await POST(request());
    expect(response.status).toBe(status === 429 ? 429 : 503);
    const message = await response.text();
    expect(message).not.toContain("private-provider-content");
    expect(message).not.toContain("test-google-key");
    if (status === 429) expect(message).toContain("usage limit");
    expect(googleFetch).toHaveBeenCalledTimes(1);
    const retry = await POST(request());
    expect(retry.headers.get("X-Simplify-Cache")).toBe("miss");
    expect(await retry.text()).toBe("A clear explanation.");
  },
);
