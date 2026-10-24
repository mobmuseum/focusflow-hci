"use client";
import { useId } from "react";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { Toggle } from "@/components/ui/toggle";
export function FocusControls() {
  const { update } = useApp();
  const settings = useReaderSettings();
  const id = useId();
  return (
    <fieldset className="mb-6 border-b pb-5">
      <legend className="sr-only">Line focus</legend>
      <div className="flex items-center justify-between gap-3">
        <label
          id={`${id}-label`}
          htmlFor={`${id}-toggle`}
          className="text-sm font-semibold"
        >
          Line focus
        </label>
        <Toggle
          id={`${id}-toggle`}
          labelledBy={`${id}-label`}
          checked={settings.lineFocus}
          onChange={(value) => update("lineFocus", value)}
        />
      </div>
      <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
        Keep one part in focus while the surrounding text stays readable.
      </p>
      <label htmlFor={`${id}-granularity`} className="text-sm">
        Focus unit
        <select
          id={`${id}-granularity`}
          className="field mt-2"
          value={settings.granularity}
          disabled={!settings.lineFocus}
          onChange={(event) =>
            update(
              "granularity",
              event.target.value === "sentence" ? "sentence" : "paragraph",
            )
          }
        >
          <option value="paragraph">Paragraph</option>
          <option value="sentence">Sentence</option>
        </select>
      </label>
    </fieldset>
  );
}
