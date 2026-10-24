"use client";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

export function ParagraphSimplifyButton({
  paragraphIndex,
  busy,
  tooLong,
  onSimplify,
}: {
  paragraphIndex: number;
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
        className="sticky top-[calc(var(--sticky-height,76px)+1rem)] h-11 w-11 border-primary bg-tint px-0 text-primary hover:bg-muted"
        onClick={onSimplify}
      >
        <Icon name="spark" />
      </Button>
    </div>
  );
}
