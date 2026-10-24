import Link from "next/link";
export default function NotFound() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-xl px-6 py-24"
    >
      <p className="eyebrow">FocusFlow</p>
      <h1 className="mt-4 text-3xl font-bold">We couldn’t find that page.</h1>
      <p className="mt-4 text-muted-foreground">
        Your documents are in your workspace.
      </p>
      <Link
        className="mt-6 inline-flex min-h-11 items-center text-primary underline"
        href="/dashboard"
      >
        Return to documents
      </Link>
    </main>
  );
}
