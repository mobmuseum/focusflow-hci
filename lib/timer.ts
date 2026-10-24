import { z } from "zod";
export interface TaskTimer {
  taskId: string;
  stepId: string;
  durationMs: number;
  remainingMs: number;
  startedAt: number | null;
  state: "running" | "paused" | "finished" | "idle";
  version: number;
}
export const timerActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("start"),
      stepId: z.string().uuid(),
      version: z.number().int().nonnegative().nullable(),
    })
    .strict(),
  z
    .object({
      action: z.enum(["pause", "resume", "reset", "finish"]),
      version: z.number().int().nonnegative(),
    })
    .strict(),
]);
export type TimerAction = z.infer<typeof timerActionSchema>;
/** Recompute from an absolute timestamp; display ticks never decrement state. */
export function remainingAt(timer: TaskTimer, now: number) {
  if (timer.state !== "running" || timer.startedAt === null)
    return timer.remainingMs;
  return Math.max(
    0,
    Math.min(
      timer.durationMs,
      timer.remainingMs - Math.max(0, now - timer.startedAt),
    ),
  );
}
export function advanceTimer(
  timer: TaskTimer,
  action: "pause" | "resume" | "reset" | "finish",
  now: number,
): TaskTimer {
  const remainingMs = remainingAt(timer, now);
  const version = timer.version + 1;
  switch (action) {
    case "pause":
      if (timer.state !== "running")
        throw new Error("Only a running timer can be paused.");
      return {
        ...timer,
        remainingMs,
        startedAt: null,
        state: remainingMs ? "paused" : "finished",
        version,
      };
    case "resume":
      if (timer.state !== "paused" || !remainingMs)
        throw new Error("Only a paused timer can be resumed.");
      return { ...timer, startedAt: now, state: "running", version };
    case "reset":
      return {
        ...timer,
        remainingMs: timer.durationMs,
        startedAt: null,
        state: "idle",
        version,
      };
    case "finish":
      if (timer.state !== "running" || remainingMs > 0)
        throw new Error("The timer has not finished yet.");
      return {
        ...timer,
        remainingMs: 0,
        startedAt: null,
        state: "finished",
        version,
      };
  }
}
export function timerLabel(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
