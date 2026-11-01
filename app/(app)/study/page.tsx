import Link from "next/link";
import { requirePageIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { taskRepository } from "@/lib/server/task-repository";
import { ParticipantStudy } from "@/components/study/participant-study";
export default async function StudyPage() {
  const identity = await requirePageIdentity();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-5xl px-4 py-8 sm:px-8"
    >
      <p className="eyebrow text-secondary">Your choice, your pace</p>
      <h1 className="mt-3 text-3xl font-bold">Study participation</h1>
      <p className="my-5 text-muted-foreground">
        Taking part is optional. Your personal workspace remains available.
      </p>
      {identity.researcher && (
        <Link
          href="/study/researcher"
          className="mb-5 inline-flex min-h-11 items-center font-semibold text-primary"
        >
          Open researcher workspace
        </Link>
      )}
      <ParticipantStudy
        documents={await repository.listDocuments(identity.userId)}
        tasks={await taskRepository.list(identity.userId)}
      />
    </main>
  );
}
