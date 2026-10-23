import { notFound } from "next/navigation";
import { requirePageIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
export default async function ReaderPage({ params }: { params: Promise<{ docId: string }> }) {
  const identity = await requirePageIdentity();
  const { docId } = await params;
  const document = repository.document(identity.userId, docId);
  if (!document) notFound();
  return <main id="main-content" className="mx-auto max-w-3xl p-6 py-10"><article className="panel p-6 sm:p-10"><h1 className="mb-8 text-3xl font-bold">{document.title}</h1><div className="reader-copy space-y-6">{document.paragraphs.map(p => <p key={p.id} className="whitespace-pre-line">{p.text}</p>)}</div></article></main>;
}
