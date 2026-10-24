"use client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

export function ParagraphSimplifyButton({
  paragraphIndex,
  active,
  busy,
  tooLong,
  onSimplify,
}: {
  paragraphIndex: number;
  active: boolean;
  busy: boolean;
  tooLong: boolean;
  onSimplify: () => void;
}) {
  const label = `Simplify paragraph ${paragraphIndex + 1}`;
  return (
    <div
      className="self-stretch py-3"
      title={
        tooLong
          ? "Select a shorter passage to simplify (up to 6,000 characters)."
          : label
      }
    >
      <Button
        type="button"
        variant="outline"
        aria-label={label}
        disabled={busy || tooLong}
        className={cn(
          "sticky top-40 h-11 w-11 px-0 text-muted-foreground hover:border-primary hover:bg-tint hover:text-primary sm:top-24",
          active && "border-primary bg-tint text-primary",
        )}
        onClick={onSimplify}
      >
        <Icon name="spark" />
      </Button>
    </div>
  );
}
