"use client";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { conditionPolicy } from "@/lib/condition";
import { readerStyle } from "@/lib/reader-style";
import { TypographyControls } from "@/components/reader/typography-controls";
import { Icon } from "@/components/ui/icon";
export function SettingsWorkspace() {
  const { identity } = useApp();
  const settings = useReaderSettings();
  if (!conditionPolicy(identity.participant.condition).typography)
    return (
      <section className="panel mt-8 max-w-2xl p-7">
        <h2 className="text-xl font-bold">Plain reading is active</h2>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          Your study condition uses a plain reader. Reading aids and
          customization are disabled, and your saved FocusFlow preferences are
          kept for later.
        </p>
      </section>
    );
  return (
    <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
      <section className="panel p-6 sm:p-8" aria-labelledby="calibration-title">
        <h2
          id="calibration-title"
          className="mb-6 flex items-center gap-2 text-xl font-bold"
        >
          <Icon name="tune" className="text-primary" />
          Your reading atmosphere
        </h2>
        <TypographyControls />
      </section>
      <aside
        className="panel p-6 sm:p-8 lg:sticky lg:top-24"
        aria-label="Live reading preview"
      >
        <h2 className="mb-6 flex items-center gap-2 text-xl font-bold">
          <Icon name="book" className="text-secondary" />
          Live reading preview
        </h2>
        <div
          className="reader-copy rounded-md border p-5"
          style={readerStyle(settings, identity.participant.condition)}
        >
          <p>
            Reading gives us space to follow an idea. Sometimes a little more
            room between lines helps us find our place.
          </p>
          <p className="mt-6">
            Try a different typeface, adjust the text size, or choose a calmer
            background. There is no single right setting.
          </p>
        </div>
        <p className="mt-5 rounded-md bg-tint p-4 text-sm leading-relaxed text-muted-foreground">
          These preferences follow you into every document. You can change them
          at any time.
        </p>
      </aside>
    </div>
  );
}
