"use client";
import { useEffect, useRef } from "react";
import { useSessionStore } from "@/stores/session";
import { changeFocusMode } from "@/lib/focus-mode";
import { conditionPolicy } from "@/lib/condition";
import { useApp } from "@/components/app-provider";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
export function FocusModeToggle({
  page,
  exit = false,
}: {
  page: "reader" | "tasks";
  exit?: boolean;
}) {
  const enabled = conditionPolicy(
    useApp().identity.participant.condition,
  ).focusMode;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (exit) ref.current?.focus();
  }, [exit]);
  if (!enabled) return null;
  return (
    <Button
      ref={ref}
      data-focus-toggle
      variant={exit ? "default" : "outline"}
      onClick={() =>
        changeFocusMode(!useSessionStore.getState().focusMode, page, "button")
      }
    >
      <Icon name={exit ? "close" : "tune"} />
      {exit ? "Leave focus mode" : "Enter focus mode"}
    </Button>
  );
}
