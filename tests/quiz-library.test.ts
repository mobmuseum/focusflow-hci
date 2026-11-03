import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import {
  GET,
  POST,
  DELETE,
} from "@/app/api/study/researcher/quiz-library/route";
import { POST as reuse } from "@/app/api/study/researcher/quizzes/[quizId]/reuse/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { studyRepository } from "@/lib/server/study-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { sessionExport, responseExport } from "@/lib/server/study-reporting";
import { database } from "@/lib/server/db";
import { createDocument } from "@/lib/documents";
import {
  quizLibraryImportSchema,
  gradeQuiz,
  validateQuiz,
} from "@/lib/study-quiz";
import { courseStudyDraft } from "@/lib/study-consent";
import type { Identity } from "@/lib/models";
const material = quizLibraryImportSchema.parse(
  JSON.parse(
    readFileSync("research-materials/rainwater/quiz-library.json", "utf8"),
  ),
);
let researcher: Identity;
async function person(name: string) {
  return (await repository.identity(await createUser(name, null, null)))!;
}
async function requestQuiz(
  condition: "focusflow" | "baseline" = "baseline",
  source = material.source,
) {
  const identity = await person("Participant");
  await studyRepository.consent(
    identity,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    researcher.userId,
    identity.participant.id,
    condition,
  );
  const document = createDocument({
    title: "Reading",
    text: source,
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  return {
    identity,
    document,
    quiz: await quizRepository.request(identity, document.id),
  };
}
function request(body: unknown, method = "POST") {
  return new Request(
    "http://localhost:3000/api/study/researcher/quiz-library",
    {
      method,
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
}
beforeEach(async () => {
  researcher = await person("Researcher");
  await database()
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(researcher.userId, new Date().toISOString());
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  await studyRepository.saveConfig(
    researcher.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
});
it("validates the fixed reading and key, with scores spanning zero to five", () => {
  expect(material.source).toBe(
    readFileSync("research-materials/rainwater/reading.txt", "utf8").trim(),
  );
  expect(validateQuiz(material.content, material.source)).toEqual(
    material.content,
  );
  const answers = material.content.questions.map((question) => question.answer);
  expect(gradeQuiz(material.content, answers)).toBe(5);
  expect(
    gradeQuiz(
      material.content,
      answers.map((answer) => (answer + 1) % 4),
    ),
  ).toBe(0);
});
it("requires a researcher role, same origin and explicit reusable-material permission", async () => {
  const student = await person("Student");
  vi.mocked(requireIdentity).mockResolvedValue(student);
  expect((await GET()).status).toBe(403);
  expect(
    (await POST(request({ action: "import", reusable: true, quiz: material })))
      .status,
  ).toBe(403);
  expect(
    (await DELETE(request({ id: researcher.userId }, "DELETE"))).status,
  ).toBe(403);
  await expect(
    quizLibraryRepository.import(student.userId, material),
  ).rejects.toThrow("Researcher access");
  await expect(quizLibraryRepository.list(student.userId)).rejects.toThrow(
    "Researcher access",
  );
  await expect(
    quizLibraryRepository.delete(student.userId, researcher.userId),
  ).rejects.toThrow("Researcher access");
  await expect(
    quizLibraryRepository.reuse(
      student.userId,
      researcher.userId,
      researcher.userId,
      0,
    ),
  ).rejects.toThrow("Researcher access");
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  for (const extra of [
    { reusable: false },
    { reusable: undefined },
    { researcher: true },
  ])
    expect(
      (
        await POST(
          request({
            action: "import",
            reusable: true,
            quiz: material,
            ...extra,
          }),
        )
      ).status,
    ).toBe(400);
  const cross = request({ action: "import", reusable: true, quiz: material });
  cross.headers.set("origin", "https://outside.example");
  expect((await POST(cross)).status).toBe(403);
  const foreignDelete = request({ id: researcher.userId }, "DELETE");
  foreignDelete.headers.set("origin", "https://outside.example");
  expect((await DELETE(foreignDelete)).status).toBe(403);
  expect(
    (
      await POST(
        request({
          action: "import",
          reusable: true,
          quiz: {
            ...material,
            content: { questions: material.content.questions.slice(0, 4) },
          },
        }),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await POST(
        request({
          action: "import",
          reusable: true,
          quiz: {
            ...material,
            source: "Unrelated source reading. ".repeat(10),
          },
        }),
      )
    ).status,
  ).toBe(400);
});
it("shares immutable library copies across both conditions without revealing keys or requiring Gemini", async () => {
  const response = await POST(
    request({ action: "import", reusable: true, quiz: material }),
  );
  expect(response.status).toBe(201);
  const { quiz: saved } = await response.json();
  const otherResearcher = await person("Another researcher");
  await database()
    .prepare("INSERT INTO study_roles(user_id,granted_at) VALUES (?,?)")
    .run(otherResearcher.userId, new Date().toISOString());
  expect(
    (await quizLibraryRepository.list(otherResearcher.userId)).some(
      (item) => item.id === saved.id,
    ),
  ).toBe(true);
  const stored = (await database()
    .prepare("SELECT * FROM study_quiz_library WHERE id=?")
    .get(saved.id))!;
  expect(stored).not.toHaveProperty("participant_id");
  expect(stored.source_excerpt).toBe(material.source);
  for (const condition of ["baseline", "focusflow"] as const) {
    const { identity, document, quiz } = await requestQuiz(condition);
    const copied = await quizLibraryRepository.reuse(
      otherResearcher.userId,
      saved.id,
      quiz.id,
      quiz.version,
    );
    expect(copied).toMatchObject({
      status: "draft",
      version: 1,
      libraryId: saved.id,
      content: material.content,
    });
    await expect(
      studyRepository.start(identity, { docId: document.id, taskId: null }),
    ).rejects.toThrow("researcher review");
    const approved = await quizRepository.edit(
      researcher.userId,
      quiz.id,
      copied.version,
      "approve",
      copied.content,
    );
    expect(approved.libraryId).toBe(saved.id);
    const session = await studyRepository.start(identity, {
      docId: document.id,
      taskId: null,
    });
    await studyRepository.finish(identity, session.id);
    const publicQuiz = (await quizRepository.publicQuiz(identity, session.id))!;
    expect(publicQuiz.questions.map((question) => question.prompt)).toEqual(
      material.content.questions.map((question) => question.prompt),
    );
    for (const value of ["sourceQuote", "explanation", '"answer"', "libraryId"])
      expect(JSON.stringify(publicQuiz)).not.toContain(value);
    const answers = material.content.questions.map(
      (question) => question.answer,
    );
    expect(
      await quizRepository.answer(identity, session.id, answers, false),
    ).toBe(5);
    for (const csv of [await sessionExport(), await responseExport()]) {
      expect(csv).toContain("quiz_library_id");
      expect(csv).toContain(saved.id);
      expect(csv).not.toContain(material.content.questions[0]!.prompt);
    }
  }
  await quizLibraryRepository.delete(researcher.userId, saved.id);
  expect(await responseExport()).toContain(saved.id);
});
it("matches full passages and reanchors exact evidence when whitespace differs", async () => {
  const saved = await quizLibraryRepository.import(researcher.userId, material);
  const other = await requestQuiz(
    "baseline",
    material.source.replace("cities", "villages"),
  );
  await expect(
    quizLibraryRepository.reuse(researcher.userId, saved.id, other.quiz.id, 0),
  ).rejects.toThrow("different reading");
  const formatted = await requestQuiz(
    "focusflow",
    material.source.replace(/ /g, "\n"),
  );
  const copied = await quizLibraryRepository.reuse(
    researcher.userId,
    saved.id,
    formatted.quiz.id,
    0,
  );
  expect(copied.content!.questions[0]!.sourceQuote).toContain("\n");
  expect(validateQuiz(copied.content, copied.source)).toEqual(copied.content);
  expect(
    copied.content!.questions.map(({ prompt, options, answer }) => ({
      prompt,
      options,
      answer,
    })),
  ).toEqual(
    material.content.questions.map(({ prompt, options, answer }) => ({
      prompt,
      options,
      answer,
    })),
  );
});
it("rejects stale or frozen reuse and preserves provenance only for unchanged content", async () => {
  const saved = await quizLibraryRepository.import(researcher.userId, material);
  const { identity, quiz } = await requestQuiz();
  await expect(
    quizLibraryRepository.save(researcher.userId, quiz.id, 0, "Draft"),
  ).rejects.toThrow("Approve");
  const copied = await quizLibraryRepository.reuse(
    researcher.userId,
    saved.id,
    quiz.id,
    0,
  );
  await expect(
    quizLibraryRepository.reuse(researcher.userId, saved.id, quiz.id, 0),
  ).rejects.toThrow("changed");
  const changed = structuredClone(copied.content!);
  changed.questions[0]!.prompt += " Consider the passage.";
  const edited = await quizRepository.edit(
    researcher.userId,
    quiz.id,
    copied.version,
    "save",
    changed,
  );
  expect(edited.libraryId).toBeNull();
  const approved = await quizRepository.edit(
    researcher.userId,
    quiz.id,
    edited.version,
    "approve",
    edited.content,
  );
  await expect(
    quizLibraryRepository.reuse(
      researcher.userId,
      saved.id,
      quiz.id,
      approved.version,
    ),
  ).rejects.toThrow("frozen");
  const second = await quizLibraryRepository.save(
    researcher.userId,
    quiz.id,
    approved.version,
    "Revised quiz",
  );
  expect(second.id).not.toBe(saved.id);
  await studyRepository.withdraw(identity);
  expect(
    (await quizLibraryRepository.list(researcher.userId)).some(
      (item) => item.id === second.id,
    ),
  ).toBe(true);
});
it("validates reuse IDs, versions, origin and role at the API boundary", async () => {
  const saved = await quizLibraryRepository.import(researcher.userId, material);
  const { identity, quiz } = await requestQuiz();
  const context = { params: Promise.resolve({ quizId: quiz.id }) };
  const input = { templateId: saved.id, version: 0 };
  vi.mocked(requireIdentity).mockResolvedValue(identity);
  expect((await reuse(request(input), context)).status).toBe(403);
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  const cross = request(input);
  cross.headers.set("origin", "https://outside.example");
  expect((await reuse(cross, context)).status).toBe(403);
  for (const extra of [
    { version: -1 },
    { templateId: "bad" },
    { reviewed: true },
  ])
    expect((await reuse(request({ ...input, ...extra }), context)).status).toBe(
      400,
    );
  expect((await reuse(request(input), context)).status).toBe(200);
  expect((await reuse(request(input), context)).status).toBe(409);
});
