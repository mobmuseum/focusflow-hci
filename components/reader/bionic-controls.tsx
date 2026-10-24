"use client";
import { useId } from "react";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { Toggle } from "@/components/ui/toggle";
export function BionicControls() {
  const { update } = useApp();
  const settings = useReaderSettings();
  const id = useId();
  return (
    <fieldset className="mb-6 border-b pb-5">
      <legend className="sr-only">Bionic reading</legend>
      <div className="flex items-center justify-between gap-3">
        <label
          id={`${id}-label`}
          htmlFor={`${id}-toggle`}
          className="text-sm font-semibold"
        >
          Bionic text
        </label>
        <Toggle
          id={`${id}-toggle`}
          labelledBy={`${id}-label`}
          checked={settings.bionic}
          onChange={(value) => update("bionic", value)}
        />
      </div>
      <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
        Emphasize the beginning of each word. Try it and see what suits you.
      </p>
      <label
        htmlFor={`${id}-intensity`}
        className="flex items-center justify-between text-sm"
      >
        <span>Bionic intensity</span>
        <output htmlFor={`${id}-intensity`} className="font-semibold">
          {Math.round(settings.intensity * 100)}%
        </output>
      </label>
      <input
        id={`${id}-intensity`}
        type="range"
        min={10}
        max={80}
        step={5}
        value={Math.round(settings.intensity * 100)}
        disabled={!settings.bionic}
        aria-valuetext={`${Math.round(settings.intensity * 100)} percent of each word`}
        onChange={(event) =>
          update("intensity", Number(event.target.value) / 100)
        }
      />
    </fieldset>
  );
}
