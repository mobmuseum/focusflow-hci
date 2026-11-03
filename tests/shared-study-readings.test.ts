import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/server/auth", async (original) => ({
  ...(await original<typeof import("@/lib/server/auth")>()),
  requireIdentity: vi.fn(),
}));
import {
  GET as readShared,
  PATCH as editShared,
} from "@/app/api/study/researcher/quiz-library/[quizId]/route";
import { POST as upload } from "@/app/api/study/researcher/quiz-library/route";
import {
  GET as listReadings,
  POST as selectReading,
} from "@/app/api/study/readings/route";
import { POST as generate } from "@/app/api/study/researcher/quiz-library/[quizId]/generate/route";
import { createUser, requireIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { quizLibraryRepository } from "@/lib/server/quiz-library-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { studyRepository } from "@/lib/server/study-repository";
import { database } from "@/lib/server/db";
import { createDocument } from "@/lib/documents";
import { quizLibraryImportSchema } from "@/lib/study-quiz";
import { courseStudyDraft } from "@/lib/study-consent";
import { responseExport, sessionExport } from "@/lib/server/study-reporting";
import type { Identity } from "@/lib/models";

const material = quizLibraryImportSchema.parse(
  JSON.parse(
    readFileSync("research-materials/rainwater/quiz-library.json", "utf8"),
  ),
);
const reading = {
  title: "How Cities Manage Rainwater",
  source: material.source,
  format: "txt" as const,
  pageCount: 1,
};
let researcher: Identity;
const provider = vi.fn<typeof fetch>();
async function person(name: string) {
  return (await repository.identity(await createUser(name, null, null)))!;
}
function request(body: unknown, method = "POST") {
  return new Request("http://localhost:3000/api/study/readings", {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
const context = (id: string) => ({ params: Promise.resolve({ quizId: id }) });
async function enrolled(condition: "focusflow" | "baseline") {
  const identity = await person(condition);
  await studyRepository.consent(
    identity,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    researcher.userId,
    identity.participant.id,
    condition,
  );
  return identity;
}
async function approved() {
  const quiz = await quizLibraryRepository.upload(researcher.userId, reading);
  return quizLibraryRepository.edit(
    researcher.userId,
    quiz.id,
    quiz.version,
    "approve",
    material.content,
  );
}
const ratings = {
  mentalDemand: 20,
  physicalDemand: 0,
  temporalDemand: 10,
  performance: 10,
  effort: 20,
  frustration: 0,
};
beforeEach(async () => {
  await database().prepare("DELETE FROM study_quiz_library").run();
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
  provider.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("lets an unenrolled researcher upload a reading and directly approve a reviewed quiz", async () => {
  expect(
    await studyRepository.enrollment(researcher.participant.id),
  ).toBeNull();
  const result = await upload(
    request({ action: "reading", reusable: true, reading }),
  );
  expect(result.status).toBe(201);
  const { quiz } = await result.json();
  expect(quiz).toMatchObject({
    source: material.source,
    content: null,
    status: "draft",
    version: 0,
  });
  const input = {
    action: "approve",
    version: 0,
    content: material.content,
    reviewed: false,
  };
  expect(
    (await editShared(request(input, "PATCH"), context(quiz.id))).status,
  ).toBe(400);
  const approvedResponse = await editShared(
    request({ ...input, reviewed: true }, "PATCH"),
    context(quiz.id),
  );
  expect(approvedResponse.status).toBe(200);
  expect((await approvedResponse.json()).quiz).toMatchObject({
    status: "approved",
    version: 1,
    content: material.content,
  });
  expect(
    (
      await editShared(
        request({ ...input, version: 1, reviewed: true }, "PATCH"),
        context(quiz.id),
      )
    ).status,
  ).toBe(409);
  await expect(
    quizLibraryRepository.upload(researcher.userId, reading, {
      id: quiz.id,
      version: 1,
    }),
  ).rejects.toThrow("frozen");
  expect(await quizRepository.list(researcher.participant.id)).toEqual([]);
  expect(provider).not.toHaveBeenCalled();
});

it("protects upload, review, approval and selection against participant roles, origin and forged fields", async () => {
  const quiz = await quizLibraryRepository.upload(researcher.userId, reading);
  const student = await person("Student");
  vi.mocked(requireIdentity).mockResolvedValue(student);
  expect(
    (await upload(request({ action: "reading", reusable: true, reading })))
      .status,
  ).toBe(403);
  expect(
    (await readShared(new Request("http://localhost:3000"), context(quiz.id)))
      .status,
  ).toBe(403);
  expect(
    (
      await editShared(
        request(
          {
            action: "approve",
            version: 0,
            content: material.content,
            reviewed: true,
          },
          "PATCH",
        ),
        context(quiz.id),
      )
    ).status,
  ).toBe(403);
  expect((await listReadings()).status).toBe(403);
  expect((await selectReading(request({ readingId: quiz.id }))).status).toBe(
    403,
  );
  vi.mocked(requireIdentity).mockResolvedValue(researcher);
  const cross = request({ action: "reading", reusable: true, reading });
  cross.headers.set("origin", "https://elsewhere.example");
  expect((await upload(cross)).status).toBe(403);
  const crossApproval = request(
    {
      action: "approve",
      version: 0,
      content: material.content,
      reviewed: true,
    },
    "PATCH",
  );
  crossApproval.headers.set("origin", "https://elsewhere.example");
  expect((await editShared(crossApproval, context(quiz.id))).status).toBe(403);
  for (const extra of [
    { reusable: false },
    { reading: { ...reading, source: "Too short." } },
    { reading: { ...reading, source: "x".repeat(20001) } },
    { reading: { ...reading, format: "exe" } },
    { researcher: true },
  ])
    expect(
      (
        await upload(
          request({ action: "reading", reusable: true, reading, ...extra }),
        )
      ).status,
    ).toBe(400);
  const invalidContent = structuredClone(material.content);
  invalidContent.questions[0]!.sourceQuote =
    "This quotation does not exist in the passage.";
  expect(
    (
      await editShared(
        request(
          {
            action: "approve",
            version: 0,
            content: invalidContent,
            reviewed: true,
          },
          "PATCH",
        ),
        context(quiz.id),
      )
    ).status,
  ).toBe(400);
  const participant = await enrolled("baseline");
  vi.mocked(requireIdentity).mockResolvedValue(participant);
  expect(
    (
      await selectReading(
        request({ readingId: quiz.id, condition: "focusflow" }),
      )
    ).status,
  ).toBe(400);
  const foreign = request({ readingId: quiz.id });
  foreign.headers.set("origin", "https://elsewhere.example");
  expect((await selectReading(foreign)).status).toBe(403);
  expect((await selectReading(request({ readingId: quiz.id }))).status).toBe(
    404,
  );
});

it("lists only approved materials and gives both conditions independent, consent-scoped snapshots without keys", async () => {
  const saved = await approved();
  const draft = await quizLibraryRepository.upload(researcher.userId, {
    ...reading,
    title: "Unapproved draft",
  });
  const people: { identity: Identity; sessionId: string }[] = [];
  for (const condition of ["baseline", "focusflow"] as const) {
    const identity = await enrolled(condition);
    vi.mocked(requireIdentity).mockResolvedValue(identity);
    const listResponse = await listReadings();
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    expect(list.readings).toContainEqual({
      id: saved.id,
      title: reading.title,
      characters: material.source.length,
    });
    expect(
      list.readings.some((item: { id: string }) => item.id === draft.id),
    ).toBe(false);
    for (const secret of ["source", "answer", "explanation", "sourceQuote"])
      expect(JSON.stringify(list)).not.toContain(`"${secret}"`);
    const response = await selectReading(request({ readingId: saved.id }));
    expect(response.status).toBe(200);
    const copy = await response.json();
    expect(JSON.stringify(copy)).not.toContain('"answer"');
    expect(JSON.stringify(copy)).not.toContain("sourceQuote");
    expect(
      (await repository.document(identity.userId, copy.document.id))!.paragraphs
        .map((paragraph) => paragraph.text)
        .join("\n\n"),
    ).toBe(material.source);
    expect(
      await repository.document(researcher.userId, copy.document.id),
    ).toBeNull();
    expect(
      (await quizLibraryRepository.acquire(identity, saved.id)).document.id,
    ).toBe(copy.document.id);
    expect(await studyRepository.current(identity.participant.id)).toBeNull();
    const row = await database()
      .prepare(
        "SELECT expires_at,library_id,reviewer_id FROM study_quizzes WHERE id=?",
      )
      .get(copy.quiz.id);
    expect(row).toMatchObject({
      library_id: saved.id,
      reviewer_id: researcher.userId,
      expires_at: (await studyRepository.enrollment(identity.participant.id))!
        .expiresAt,
    });
    const session = await studyRepository.start(identity, {
      docId: copy.document.id,
      taskId: null,
    });
    expect(session.condition).toBe(condition);
    await studyRepository.finish(identity, session.id);
    people.push({ identity, sessionId: session.id });
  }
  await quizLibraryRepository.delete(researcher.userId, saved.id);
  for (const { identity, sessionId } of people) {
    const publicQuiz = (await quizRepository.publicQuiz(identity, sessionId))!;
    expect(publicQuiz.questions).toEqual(
      material.content.questions.map(({ prompt, options }) => ({
        prompt,
        options,
      })),
    );
    expect(
      await quizRepository.answer(
        identity,
        sessionId,
        material.content.questions.map((question) => question.answer),
        false,
      ),
    ).toBe(5);
    await studyRepository.saveTlx(identity, sessionId, ratings);
    expect(
      (await studyRepository.session(identity.participant.id, sessionId))!
        .status,
    ).toBe("completed");
  }
  expect(await responseExport()).toContain(saved.id);
  expect(await sessionExport()).toContain(saved.id);
});

it("automatically approves matching new uploads while retaining the exact reading evidence", async () => {
  const saved = await approved();
  const identity = await enrolled("baseline");
  const document = createDocument({
    title: "Matching upload",
    text: material.source.replace(/ /g, "\n"),
    format: "txt",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  const request = await quizRepository.request(identity, document.id);
  expect(request.status).toBe("approved");
  const review = await quizRepository.review(request.id);
  expect(review.libraryId).toBe(saved.id);
  expect(review.content!.questions[0]!.sourceQuote).toContain("\n");
  const changed = createDocument({
    title: "Changed reading",
    text: material.source.replace("cities", "villages"),
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, changed);
  expect((await quizRepository.request(identity, changed.id)).status).toBe(
    "requested",
  );
});

it("keeps legacy quiz-only entries private until a researcher supplies their matching common reading", async () => {
  const identity = await enrolled("focusflow");
  const document = createDocument({
    title: "Reading",
    text: material.source,
    format: "txt",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  const request = await quizRepository.request(identity, document.id);
  const reviewed = await quizRepository.edit(
    researcher.userId,
    request.id,
    0,
    "approve",
    material.content,
  );
  const saved = await quizLibraryRepository.save(
    researcher.userId,
    request.id,
    reviewed.version,
    "Legacy shared quiz",
  );
  expect(
    (await quizLibraryRepository.review(researcher.userId, saved.id)).source,
  ).toBeNull();
  await expect(
    quizLibraryRepository.edit(
      researcher.userId,
      saved.id,
      0,
      "approve",
      material.content,
    ),
  ).rejects.toThrow("matching reading");
  await expect(
    quizLibraryRepository.upload(
      researcher.userId,
      { ...reading, source: material.source + " Extra words." },
      { id: saved.id, version: 0 },
    ),
  ).rejects.toThrow("same complete reading");
  const attached = await quizLibraryRepository.upload(
    researcher.userId,
    reading,
    { id: saved.id, version: 0 },
  );
  expect(attached.version).toBe(1);
  const approved = await quizLibraryRepository.edit(
    researcher.userId,
    saved.id,
    attached.version,
    "approve",
    attached.content,
  );
  expect(approved.status).toBe("approved");
});

it("keeps imported evidence valid when Windows line endings are normalized in participant copies", async () => {
  const content = {
    questions: material.content.questions.map((question) => ({
      ...question,
      sourceQuote: question.sourceQuote.replace(/ /g, "\r\n"),
    })),
  };
  const imported = await quizLibraryRepository.import(researcher.userId, {
    ...material,
    source: material.source.replace(/ /g, "\r\n"),
    content,
  });
  const review = await quizLibraryRepository.review(
    researcher.userId,
    imported.id,
  );
  expect(review.source).not.toContain("\r");
  await quizLibraryRepository.edit(
    researcher.userId,
    imported.id,
    review.version,
    "approve",
    review.content,
  );
  const identity = await enrolled("focusflow");
  const copy = await quizLibraryRepository.acquire(identity, imported.id);
  expect((await quizRepository.review(copy.quiz.id)).content).toEqual(
    review.content,
  );
});

it("respects expiry, withdrawal and updated consent without deleting common materials", async () => {
  const saved = await approved();
  const identity = await enrolled("focusflow");
  const copy = await quizLibraryRepository.acquire(identity, saved.id);
  await studyRepository.withdraw(identity);
  await expect(
    quizLibraryRepository.acquire(identity, saved.id),
  ).rejects.toThrow("active study consent");
  await expect(quizLibraryRepository.prepared(identity)).rejects.toThrow(
    "active study consent",
  );
  expect(
    (await quizLibraryRepository.review(researcher.userId, saved.id)).status,
  ).toBe("approved");
  expect(await quizRepository.list(identity.participant.id)).toEqual([]);
  expect(
    await repository.document(identity.userId, copy.document.id),
  ).not.toBeNull();
  const other = await enrolled("baseline");
  await studyRepository.saveConfig(
    researcher.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await expect(quizLibraryRepository.acquire(other, saved.id)).rejects.toThrow(
    "updated study information",
  );
  await studyRepository.consent(
    other,
    (await studyRepository.config()).version,
  );
  await database()
    .prepare("UPDATE study_enrollments SET expires_at=0 WHERE participant_id=?")
    .run(other.participant.id);
  await expect(quizLibraryRepository.prepared(other)).rejects.toThrow(
    "active study consent",
  );
});

it("keeps one library ID tied to the same questions after any participant reuses it", async () => {
  const saved = await quizLibraryRepository.import(researcher.userId, material);
  const identity = await enrolled("baseline");
  const document = createDocument({
    title: "Reading",
    text: material.source,
    format: "txt",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  const request = await quizRepository.request(identity, document.id);
  await quizLibraryRepository.reuse(
    researcher.userId,
    saved.id,
    request.id,
    request.version,
  );
  const shared = await quizLibraryRepository.review(
    researcher.userId,
    saved.id,
  );
  expect(shared.contentLocked).toBe(true);
  const changed = structuredClone(material.content);
  changed.questions[0]!.answer = (changed.questions[0]!.answer + 1) % 4;
  await expect(
    quizLibraryRepository.edit(
      researcher.userId,
      saved.id,
      shared.version,
      "save",
      changed,
    ),
  ).rejects.toThrow("already been shared");
  await expect(
    quizLibraryRepository.claimGeneration(
      researcher.userId,
      saved.id,
      shared.version,
    ),
  ).rejects.toThrow("unused draft");
  await studyRepository.withdraw(identity);
  // Removing the participant's records cannot unlock a previously shared key.
  expect(
    (await quizLibraryRepository.review(researcher.userId, saved.id))
      .contentLocked,
  ).toBe(true);
  expect(
    (
      await quizLibraryRepository.edit(
        researcher.userId,
        saved.id,
        shared.version,
        "approve",
        shared.content,
      )
    ).status,
  ).toBe("approved");
});

it("rolls back copying atomically and rejects concurrent approval with an old revision", async () => {
  const saved = await approved();
  const identity = await enrolled("baseline");
  await expect(
    database().transaction(async () => {
      await quizLibraryRepository.acquire(identity, saved.id);
      throw new Error("Rollback");
    }),
  ).rejects.toThrow("Rollback");
  expect(await repository.listDocuments(identity.userId)).toEqual([]);
  expect(await quizRepository.list(identity.participant.id)).toEqual([]);
  const draft = await quizLibraryRepository.upload(researcher.userId, reading);
  const results = await Promise.allSettled(
    [0, 1].map(() =>
      quizLibraryRepository.edit(
        researcher.userId,
        draft.id,
        0,
        "approve",
        material.content,
      ),
    ),
  );
  expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((item) => item.status === "rejected")).toHaveLength(1);
});

it("validates Gemini drafts server-side and does not resurrect deleted or cancelled shared quizzes", async () => {
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_MODEL", "");
  const draft = {
    questions: material.content.questions.map(
      ({ prompt, options, answer, explanation }) => ({
        prompt,
        options,
        answer,
        explanation,
        sourceId: "source-1",
      }),
    ),
  };
  const response = (value: unknown = draft) =>
    Response.json({
      candidates: [
        {
          content: { parts: [{ text: JSON.stringify(value) }] },
          finishReason: "STOP",
        },
      ],
    });
  const quiz = await quizLibraryRepository.upload(researcher.userId, reading);
  provider.mockResolvedValueOnce(response());
  let result = await generate(request({ version: 0 }), context(quiz.id));
  expect(result.status).toBe(200);
  let current = (await result.json()).quiz;
  expect(current.status).toBe("draft");
  expect(current.content.questions).toHaveLength(5);
  provider.mockResolvedValueOnce(response({ questions: [] }));
  result = await generate(
    request({ version: current.version }),
    context(quiz.id),
  );
  expect(result.status).toBe(503);
  current = await quizLibraryRepository.review(researcher.userId, quiz.id);
  expect(current.status).toBe("draft");
  provider.mockImplementationOnce(async () => {
    const generating = await quizLibraryRepository.review(
      researcher.userId,
      quiz.id,
    );
    await quizLibraryRepository.cancelGeneration(
      researcher.userId,
      quiz.id,
      generating.version,
    );
    return response();
  });
  expect(
    (await generate(request({ version: current.version }), context(quiz.id)))
      .status,
  ).toBe(409);
  current = await quizLibraryRepository.review(researcher.userId, quiz.id);
  expect(current.status).toBe("draft");
  provider.mockImplementationOnce(async () => {
    await quizLibraryRepository.delete(researcher.userId, quiz.id);
    return response();
  });
  expect(
    (await generate(request({ version: current.version }), context(quiz.id)))
      .status,
  ).toBe(404);
  await expect(
    quizLibraryRepository.review(researcher.userId, quiz.id),
  ).rejects.toThrow("not found");
});
