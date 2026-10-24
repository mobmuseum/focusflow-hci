"use client";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { track } from "@/lib/telemetry";
export function ReaderTools({ children }: { children: React.ReactNode }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const title = useId();
  return (
    <>
      <aside
        className="hidden space-y-4 lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"
        aria-label="Reading tools"
      >
        <section className="panel p-5">
          <h2 className="mb-5 flex items-center gap-2 border-b pb-5 text-lg font-bold">
            <Icon name="tune" className="text-primary" />
            Reading aids
          </h2>
          {children}
        </section>
        <p className="px-3 text-center text-xs leading-relaxed text-muted-foreground">
          Adjust until the page feels comfortable.
          <br />
          Your changes save automatically.
        </p>
      </aside>
      <div className="fixed inset-x-4 bottom-4 z-30 flex justify-center lg:hidden">
        <Button
          variant="outline"
          className="min-w-48 rounded-full border-input bg-card px-6 shadow-calm"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            modal.current?.showModal();
            setOpen(true);
            track("reader_tools_toggled", { open: true });
          }}
        >
          <Icon name="tune" />
          Reading aids
        </Button>
      </div>
      <dialog
        ref={modal}
        aria-labelledby={title}
        className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border bg-card p-6 text-foreground shadow-calm backdrop:bg-black/40"
        onClose={() => {
          setOpen(false);
          track("reader_tools_toggled", { open: false });
        }}
      >
        <div className="mb-6 flex items-center justify-between border-b pb-4">
          <h2 id={title} className="text-xl font-bold">
            Reading aids
          </h2>
          <Button
            variant="ghost"
            aria-label="Close reading aids"
            onClick={() => modal.current?.close()}
          >
            <Icon name="close" />
          </Button>
        </div>
        {children}
      </dialog>
    </>
  );
}
