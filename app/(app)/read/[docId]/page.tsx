import { notFound } from "next/navigation";
import { requirePageIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { ReaderWorkspace } from "@/components/reader/reader-workspace";
import { getReaderPosition } from "@/lib/server/reader-position";
export default async function ReaderPage({
  params,
}: {
  params: Promise<{ docId: string }>;
}) {
  const identity = await requirePageIdentity();
  const { docId } = await params;
  const document = repository.document(identity.userId, docId);
  if (!document) notFound();
  return (
    <ReaderWorkspace
      document={document}
      initialParagraphIndex={getReaderPosition(identity.userId, docId)}
    />
  );
}
