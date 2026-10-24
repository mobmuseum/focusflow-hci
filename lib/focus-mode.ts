"use client";
import { useSessionStore } from "@/stores/session";
import { track } from "@/lib/telemetry";
let opener: HTMLElement | null = null;
export function changeFocusMode(
  enabled: boolean,
  page: "reader" | "tasks",
  source: "button" | "escape" | "navigation",
) {
  if (useSessionStore.getState().focusMode === enabled) return;
  if (enabled)
    opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  useSessionStore.getState().setFocusMode(enabled);
  track("focus_mode_changed", { enabled, page, source });
  if (!enabled && source !== "navigation")
    requestAnimationFrame(() => {
      if (opener?.isConnected) opener.focus();
      else
        document
          .querySelector<HTMLButtonElement>("[data-focus-toggle]")
          ?.focus();
    });
}
