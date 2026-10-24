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
beforeEach(() => {
  identity = repository.identity(createUser("Quiz participant", null, null))!;
  studyRepository.saveConfig(
    identity.userId,
    { ...courseStudyDraft, enrollmentOpen: true },
    studyRepository.config().version,
  );
  studyRepository.consent(identity, studyRepository.config().version);
  studyRepository.assign(identity.userId, identity.participant.id, "baseline");
});
it("requires explicit owned submissions, exact source quotes and researcher approval in baseline too", () => {
  const document = createDocument({
    title: "Personal reading",
    text: source,
    format: "paste",
    pageCount: 1,
  });
  repository.saveDocument(identity.userId, document);
  const request = quizRepository.request(identity, document.id);
  expect(quizRepository.request(identity, document.id).id).toBe(request.id);
  expect(() =>
    studyRepository.start(identity, { docId: document.id, taskId: null }),
  ).toThrow("researcher review");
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
  quizRepository.edit(identity.userId, request.id, 0, "approve", content);
  expect(() =>
    quizRepository.edit(identity.userId, request.id, 1, "save", content),
  ).toThrow("frozen");
  const session = studyRepository.start(identity, {
    docId: document.id,
    taskId: null,
  });
  expect(() => quizRepository.publicQuiz(identity, session.id)).toThrow(
    "Finish",
  );
  studyRepository.finish(identity, session.id);
  const quiz = quizRepository.publicQuiz(identity, session.id)!;
  expect(quiz.questions).toHaveLength(5);
  expect(JSON.stringify(quiz)).not.toContain("sourceQuote");
  expect(JSON.stringify(quiz)).not.toContain('"answer"');
  expect(
    quizRepository.answer(identity, session.id, [0, 0, 1, 0, 0], false),
  ).toBe(4);
  expect(() =>
    quizRepository.answer(identity, session.id, [0, 0, 0, 0, 0], false),
  ).toThrow("another submission");
  studyRepository.saveTlx(identity, session.id, {
    mentalDemand: 5,
    physicalDemand: 0,
    temporalDemand: 10,
    performance: 20,
    effort: 5,
    frustration: 0,
  });
  expect(
    studyRepository.session(identity.participant.id, session.id)!.status,
  ).toBe("completed");
});
