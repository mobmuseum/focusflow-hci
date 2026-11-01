import { requirePageIdentity } from "@/lib/server/auth";
import { Icon } from "@/components/ui/icon";
import { DocumentImport } from "@/components/document-import";
import { repository } from "@/lib/server/repository";
import Link from "next/link";
import { taskRepository } from "@/lib/server/task-repository";
import { TaskOverview } from "@/components/tasks/task-overview";
export default async function Dashboard() {
  const identity = await requirePageIdentity();
  const documents = await repository.listDocuments(identity.userId);
  const tasks = await taskRepository.list(identity.userId);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-6xl px-4 py-10 sm:px-8"
    >
      <section className="panel px-6 py-8 sm:p-10">
        <p className="eyebrow flex items-center gap-2 text-secondary">
          <Icon name="sun" />A calm place to begin
        </p>
        <h1 className="mt-4 text-3xl font-bold">
          Welcome, {identity.displayName}.
        </h1>
        <p className="mt-3 max-w-xl text-lg leading-relaxed text-muted-foreground">
          One document, one thought at a time.
          <br />
          Choose what you’d like to spend time with.
        </p>
      </section>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
        <DocumentImport />
        <section className="panel p-6 sm:p-8" aria-labelledby="library-title">
          <div className="mb-6 flex items-center justify-between">
            <h2 id="library-title" className="text-xl font-bold">
              Your reading
            </h2>
            <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
              {documents.length}{" "}
              {documents.length === 1 ? "document" : "documents"}
            </span>
          </div>
          {documents.length ? (
            <ul className="space-y-3">
              {documents.map((doc) => (
                <li key={doc.id}>
                  <Link
                    className="group flex items-start gap-3 rounded-md border p-4 hover:bg-tint"
                    href={`/read/${doc.id}`}
                  >
                    <Icon name="file" className="mt-1 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words font-semibold group-hover:text-primary">
                        {doc.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {doc.format.toUpperCase()} ·{" "}
                        {Math.max(1, Math.ceil(doc.characterCount / 1200))} min
                        read
                        {doc.format === "pdf"
                          ? ` · ${doc.pageCount} pages`
                          : ""}
                      </p>
                    </div>
                    <Icon
                      name="arrow"
                      className="mt-1 shrink-0 text-muted-foreground"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-md border border-dashed px-5 py-10 text-center">
              <Icon name="book" className="mx-auto mb-4 h-8 w-8 text-primary" />
              <h3 className="font-semibold">A fresh page</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Your documents will be here when you need them. Paste some text
                or choose a file to begin.
              </p>
            </div>
          )}
          <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Icon name="shield" className="shrink-0" />
            Only you can access documents in your profile. Usage events never
            include their text.
          </p>
        </section>
      </div>
      <TaskOverview tasks={tasks} condition={identity.participant.condition} />
    </main>
  );
}
