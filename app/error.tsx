"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-xl px-6 py-24"
    >
      <h1 className="text-3xl font-bold">That didn’t load.</h1>
      <p className="my-6 text-muted-foreground">
        Try again. Your saved documents will still be here.
      </p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
