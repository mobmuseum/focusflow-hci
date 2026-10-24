import { cn } from "@/lib/utils";
export function ProgressRing({
  completed,
  total,
  label,
  small = false,
}: {
  completed: number;
  total: number;
  label: string;
  small?: boolean;
}) {
  const fraction = Math.max(0, Math.min(1, total ? completed / total : 0));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(1, total)}
      aria-valuenow={Math.min(completed, Math.max(1, total))}
      aria-valuetext={`${completed} of ${total} steps complete`}
      className={cn("relative shrink-0", small ? "h-14 w-14" : "h-24 w-24")}
    >
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          className="text-border"
        />
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={100 * (1 - fraction)}
          className="text-secondary transition-[stroke-dashoffset] duration-200 motion-reduce:transition-none"
        />
      </svg>
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center font-bold text-foreground",
          small ? "text-xs" : "text-xl",
        )}
      >
        {Math.round(fraction * 100)}%
      </span>
    </div>
  );
}
