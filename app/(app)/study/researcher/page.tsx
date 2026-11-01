import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageIdentity } from "@/lib/server/auth";
import { isResearcher } from "@/lib/server/study-access";
import { ResearcherWorkspace } from "@/components/study/researcher-workspace";
export default async function ResearcherPage() {
  const identity = await requirePageIdentity();
  if (!(await isResearcher(identity.userId))) notFound();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-6xl px-4 py-8 sm:px-8"
    >
      <Link
        href="/study"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary"
      >
        Study participation
      </Link>
      <p className="eyebrow mt-4 text-secondary">HCI course research</p>
      <h1 className="mb-6 mt-3 text-3xl font-bold">Researcher workspace</h1>
      <ResearcherWorkspace />
    </main>
  );
}
