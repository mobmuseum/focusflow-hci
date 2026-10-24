import { it, expect } from "vitest";
import { readerStyle } from "@/lib/reader-style";
import { defaultSettings } from "@/lib/settings";
it("applies saved typography only when the participant condition permits it", () => {
  const settings = {
    ...defaultSettings,
    fontSize: 30,
    font: "dyslexic" as const,
  };
  expect(readerStyle(settings, "focusflow")).toMatchObject({
    "--reader-size": "30px",
    "--reader-font": "OpenDyslexic",
  });
  expect(readerStyle(settings, "baseline")).toMatchObject({
    "--reader-size": "19px",
    "--reader-font": "Atkinson",
  });
});
