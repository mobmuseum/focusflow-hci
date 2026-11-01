import { beforeEach, expect, it } from "vitest";
import { createUser } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { createDocument } from "@/lib/documents";
import { studyRepository } from "@/lib/server/study-repository";
import { quizRepository } from "@/lib/server/study-quiz-repository";
import { validateQuiz } from "@/lib/study-quiz";
import { courseStudyDraft } from "@/lib/study-consent";
import type { Identity } from "@/lib/models";
let identity: Identity;
const source =
  "Working memory holds information for a short time. Attention helps people follow an idea. This reading describes learning and effort.";
const content = {
  questions: Array.from({ length: 5 }, (_, index) => ({
    prompt: `Which statement follows from the reading, question ${index + 1}?`,
    options: [
      "Short term information",
      "A new invented theory",
      "Nothing is explained",
      "An unsupported claim",
    ],
    answer: 0,
    explanation: "The reading describes short term information.",
    sourceQuote: "Working memory holds information for a short time.",
  })),
};
beforeEach(async () => {
  identity = (await repository.identity(
    await createUser("Quiz participant", null, null),
  ))!;
  await studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    (await studyRepository.config()).version,
  );
  await studyRepository.consent(
    identity,
    (await studyRepository.config()).version,
  );
  await studyRepository.assign(
    identity.userId,
    identity.participant.id,
    "baseline",
  );
});
it("requires explicit owned submissions, exact source quotes and researcher approval in baseline too", async () => {
  const document = createDocument({
    title: "Personal reading",
    text: source,
    format: "paste",
    pageCount: 1,
  });
  await repository.saveDocument(identity.userId, document);
  const request = await quizRepository.request(identity, document.id);
  expect((await quizRepository.request(identity, document.id)).id).toBe(
    request.id,
  );
  await expect(
    async () =>
      await studyRepository.start(identity, {
        docId: document.id,
        taskId: null,
      }),
  ).rejects.toThrow("researcher review");
  expect(() =>
    validateQuiz(
      {
        questions: content.questions.map((question) => ({
          ...question,
          sourceQuote: "A fabricated source quotation.",
        })),
      },
      source,
    ),
  ).toThrow("source quote");
  await quizRepository.edit(identity.userId, request.id, 0, "approve", content);
  await expect(
    async () =>
      await quizRepository.edit(
        identity.userId,
        request.id,
        1,
        "save",
        content,
      ),
  ).rejects.toThrow("frozen");
  const session = await studyRepository.start(identity, {
    docId: document.id,
    taskId: null,
  });
  await expect(
    async () => await quizRepository.publicQuiz(identity, session.id),
  ).rejects.toThrow("Finish");
  await studyRepository.finish(identity, session.id);
  const quiz = (await quizRepository.publicQuiz(identity, session.id))!;
  expect(quiz.questions).toHaveLength(5);
  expect(JSON.stringify(quiz)).not.toContain("sourceQuote");
  expect(JSON.stringify(quiz)).not.toContain('"answer"');
  expect(
    await quizRepository.answer(identity, session.id, [0, 0, 1, 0, 0], false),
  ).toBe(4);
  await expect(
    async () =>
      await quizRepository.answer(identity, session.id, [0, 0, 0, 0, 0], false),
  ).rejects.toThrow("another submission");
  await studyRepository.saveTlx(identity, session.id, {
    mentalDemand: 5,
    physicalDemand: 0,
    temporalDemand: 10,
    performance: 20,
    effort: 5,
    frustration: 0,
  });
  expect(
    (await studyRepository.session(identity.participant.id, session.id))!
      .status,
  ).toBe("completed");
});
