import type { CSSProperties } from "react";
import { conditionPolicy, type Condition } from "@/lib/condition";
import { defaultSettings, type ReaderSettings } from "@/lib/settings";
export function readerStyle(
  settings: ReaderSettings,
  condition: Condition,
): CSSProperties {
  const effective = conditionPolicy(condition).typography
    ? settings
    : defaultSettings;
  return {
    "--reader-font":
      effective.font === "dyslexic"
        ? "OpenDyslexic"
        : effective.font === "system"
          ? "system-ui"
          : "Atkinson",
    "--reader-size": `${effective.fontSize}px`,
    "--reader-line-height": effective.lineHeight,
    "--reader-spacing": `${effective.letterSpacing}px`,
  } as CSSProperties;
}
