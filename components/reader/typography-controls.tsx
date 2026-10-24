"use client";
import { useId } from "react";
import { useApp, useReaderSettings } from "@/components/app-provider";
import { Button } from "@/components/ui/button";
import { settingsSchema } from "@/lib/settings";
const themes = [
  { value: "light", label: "Calm cream", canvas: "#f6f4ef", ink: "#171c26" },
  { value: "dark", label: "Restful dark", canvas: "#141720", ink: "#edf0f6" },
  {
    value: "contrast",
    label: "High contrast",
    canvas: "#ffffff",
    ink: "#000000",
  },
] as const;
export function TypographyControls({ compact = false }: { compact?: boolean }) {
  const { update, reset } = useApp();
  const settings = useReaderSettings();
  const id = useId();
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-3 text-sm font-semibold">Theme</legend>
        <div className={compact ? "space-y-2" : "grid gap-3 sm:grid-cols-3"}>
          {themes.map((theme) => (
            <label
              key={theme.value}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border p-3 ${settings.theme === theme.value ? "border-primary bg-tint" : "border-input bg-card"}`}
            >
              <input
                name={`${id}-theme`}
                type="radio"
                value={theme.value}
                checked={settings.theme === theme.value}
                onChange={() => update("theme", theme.value)}
              />
              <span
                className="h-6 w-7 rounded border border-input"
                style={{ backgroundColor: theme.canvas }}
                aria-hidden="true"
              >
                <span
                  className="mx-1 mt-2.5 block h-0.5"
                  style={{ backgroundColor: theme.ink }}
                />
              </span>
              <span className="text-sm">{theme.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-semibold" htmlFor={`${id}-font`}>
        Typeface
        <select
          id={`${id}-font`}
          className="field mt-2 font-normal"
          value={settings.font}
          onChange={(event) =>
            update("font", settingsSchema.shape.font.parse(event.target.value))
          }
        >
          <option value="atkinson">Atkinson Hyperlegible</option>
          <option value="dyslexic">OpenDyslexic</option>
          <option value="system">System sans-serif</option>
        </select>
      </label>
      <div className="space-y-3">
        {(
          [
            {
              key: "fontSize",
              label: "Font size",
              min: 16,
              max: 32,
              step: 1,
              suffix: "px",
            },
            {
              key: "lineHeight",
              label: "Line height",
              min: 1.5,
              max: 2.4,
              step: 0.1,
              suffix: "×",
            },
            {
              key: "letterSpacing",
              label: "Letter spacing",
              min: 0,
              max: 2,
              step: 0.25,
              suffix: "px",
            },
          ] as const
        ).map((control) => (
          <div key={control.key}>
            <label
              htmlFor={`${id}-${control.key}`}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span>{control.label}</span>
              <output
                htmlFor={`${id}-${control.key}`}
                className="font-semibold tabular-nums"
              >
                {settings[control.key]}
                {control.suffix}
              </output>
            </label>
            <input
              id={`${id}-${control.key}`}
              type="range"
              min={control.min}
              max={control.max}
              step={control.step}
              value={settings[control.key]}
              aria-valuetext={`${settings[control.key]}${control.suffix}`}
              onChange={(event) =>
                update(control.key, Number(event.target.value))
              }
            />
          </div>
        ))}
      </div>
      <Button variant="ghost" className="w-full" onClick={reset}>
        Reset reading preferences
      </Button>
    </div>
  );
}
