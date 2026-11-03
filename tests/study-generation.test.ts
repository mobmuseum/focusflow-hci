import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import { POST } from "@/app/api/study/researcher/quizzes/[quizId]/generate/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { createDocument } from "@/lib/documents";
import { courseStudyDraft } from "@/lib/study-consent";
import { database } from "@/lib/server/db";
import type { Identity } from "@/lib/models";
const provider = vi.fn<typeof fetch>();
const source =
  "Memory holds information briefly. Attention helps a student follow a reading. This paragraph describes learning in a simple way.";
const content = {
  questions: Array.from({ length: 5 }, (_, index) => ({
    prompt: `Which claim is supported in question ${index + 1}?`,
    options: [
      "Brief memory storage",
      "An invented law",
      "Permanent memory only",
      "No claim is made",
    ],
    answer: 0,
    explanation: "The excerpt describes brief storage.",
    sourceQuote: source,
  })),
};
const draft = {
  questions: content.questions.map(
    ({ prompt, options, answer, explanation }) => ({
      prompt,
      options,
      answer,
      explanation,
      sourceId: "source-1",
    }),
  ),
};
let student: Identity;
let researcher: Identity;
let quizId: string;
function response(value: unknown = draft, finishReason = "STOP") {
  return Response.json({
    candidates: [
      { content: { parts: [{ text: JSON.stringify(value) }] }, finishReason },
    ],
    usageMetadata: {
      promptTokenCount: 20,
      candidatesTokenCount: 50,
      totalTokenCount: 70,
    },
  });
}
function generate(version = 0) {
  return POST(
    new Request(
      `http://localhost:3000/api/study/researcher/quizzes/${quizId}/generate`,
      {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          host: "localhost:3000",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ version }),
      },
    ),
    { params: Promise.resolve({ quizId }) },
  );
}
beforeEach(async () => {
  provider.mockReset().mockImplementation(async () => response());
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  researcher = (await repository.identity(
    await createUser("Researcher", null, null),
  ))!;
  await database()
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(researcher.userId, new Date().toISOString());
  student = (await repository.identity(
    await createUser("Student", null, null),
  ))!;
  await studyRepository.saveConfig(
    researcher.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(
    student,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    researcher.userId,
    student.participant.id,
    "baseline",
  );
  const document = createDocument({
    title: "Private reading title",
    text: source,
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(student.userId, document);
  quizId = (await quizRepository.request(student, document.id)).id;
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("uses real Google structured output for a baseline participant but leaves a draft requiring review", async () => {
  const result = await generate();
  expect(result.status).toBe(200);
  const body = await result.json();
  expect(body.quiz.status).toBe("draft");
  expect(body.quiz.content).toEqual(content);
  const prompt = String(provider.mock.calls[0]![1]?.body);
  expect(prompt).toContain(source);
  expect(prompt).not.toContain("Private reading title");
  expect((await generate(0)).status).toBe(409);
});
it("clears library provenance when Gemini replaces a reused draft", async () => {
  const saved = await quizLibraryRepository.import(researcher.userId, {
    title: "Shared reading quiz",
    source,
    content,
  });
  const copied = await quizLibraryRepository.reuse(
    researcher.userId,
    saved.id,
    quizId,
    0,
  );
  expect(copied.libraryId).toBe(saved.id);
  const result = await generate(copied.version);
  expect(result.status).toBe(200);
  expect((await result.json()).quiz.libraryId).toBeNull();
});
it("denies participant generation, invalid output and raw provider errors", async () => {
  vi.mocked(requireIdentity).mockResolvedValue(student);
  expect((await generate()).status).toBe(403);
  expect(provider).not.toHaveBeenCalled();
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  provider.mockResolvedValueOnce(response({ questions: [] }));
  expect((await generate()).status).toBe(503);
  expect((await quizRepository.review(quizId)).status).toBe("requested");
  provider.mockResolvedValueOnce(response(draft, "MAX_TOKENS"));
  expect((await generate(1)).status).toBe(503);
  provider.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          code: 429,
          message: "private text and key",
          status: "RESOURCE_EXHAUSTED",
        },
      },
      { status: 429 },
    ),
  );
  const failed = await generate(2);
  expect(failed.status).toBe(429);
  expect(await failed.text()).not.toContain("private text and key");
});
it("does not resurrect quiz data if the participant withdraws during generation", async () => {
  provider.mockImplementationOnce(async () => {
    await studyRepository.withdraw(student);
    return response();
  });
  expect((await generate()).status).toBe(404);
  await expect(async () => await quizRepository.review(quizId)).rejects.toThrow(
    "not found",
  );
});
it("rejects unknown evidence IDs and allows another generation with the latest version", async () => {
  provider.mockResolvedValueOnce(
    response({
      questions: draft.questions.map((question) => ({
        ...question,
        sourceId: "invented-source",
      })),
    }),
  );
  expect((await generate()).status).toBe(503);
  expect((await quizRepository.review(quizId)).status).toBe("requested");
  expect((await generate(1)).status).toBe(200);
  expect((await quizRepository.review(quizId)).status).toBe("draft");
});
it("does not overwrite a researcher-rejected pending generation", async () => {
  provider.mockImplementationOnce(async () => {
    await quizRepository.edit(researcher.userId, quizId, 1, "reject");
    return response();
  });
  expect((await generate()).status).toBe(409);
  expect((await quizRepository.review(quizId)).status).toBe("rejected");
});

it("claims concurrent generation once before making a provider call", async () => {
  const originalReview = quizRepository.review.bind(quizRepository);
  let arrivals = 0;
  let release!: () => void;
  const bothRead = new Promise<void>((done) => {
    release = done;
  });
  const review = vi
    .spyOn(quizRepository, "review")
    .mockImplementation(async (id) => {
      const quiz = await originalReview(id);
      if (++arrivals <= 2) {
        if (arrivals === 2) release();
        await bothRead;
      }
      return quiz;
    });
  try {
    const results = await Promise.all([generate(), generate()]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(provider).toHaveBeenCalledTimes(1);
  } finally {
    review.mockRestore();
  }
});
