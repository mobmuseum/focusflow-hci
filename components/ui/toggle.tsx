"use client";
import { cn } from "@/lib/utils";
export function Toggle({
  checked,
  onChange,
  labelledBy,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelledBy: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-md"
    >
      <span
        className={cn(
          "inline-flex h-6 w-11 items-center rounded-full border border-input px-0.5",
          checked ? "border-primary bg-primary" : "bg-muted",
        )}
        aria-hidden="true"
      >
        <span
          className={cn(
            "h-[18px] w-[18px] rounded-full bg-card",
            checked && "translate-x-[18px] bg-primary-foreground",
          )}
        />
      </span>
    </button>
  );
}
