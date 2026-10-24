import { z } from "zod";

export const densitySchema = z.enum(["full", "reduced", "minimal"]);
export type Density = z.infer<typeof densitySchema>;
export const adaptivePreferencesSchema = z
  .object({
    mode: z.enum(["manual", "automatic"]).default("manual"),
    density: densitySchema.default("full"),
    checkins: z.boolean().default(true),
    checkinMinutes: z.number().int().min(5).max(60).default(20),
    breaks: z.boolean().default(true),
    breakMinutes: z.number().int().min(5).max(90).default(25),
    recovery: z.boolean().default(true),
  })
  .strict();
export type AdaptivePreferences = z.infer<typeof adaptivePreferencesSchema>;
export const defaultAdaptivePreferences = adaptivePreferencesSchema.parse({});
export const workloadItems = [
  "mentalDemand",
  "effort",
  "frustration",
  "fatigue",
] as const;
export type WorkloadItem = (typeof workloadItems)[number];
export const workloadLabels: Record<WorkloadItem, string> = {
  mentalDemand: "How mentally demanding does this feel?",
  effort: "How much effort are you using?",
  frustration: "How frustrated do you feel?",
  fatigue: "How tired do you feel?",
};
const score = z.number().int().min(1).max(5);
export const checkinSchema = z
  .object({
    mentalDemand: score.optional(),
    effort: score.optional(),
    frustration: score.optional(),
    fatigue: score.optional(),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).length >= 1 && Object.keys(value).length <= 2,
    "Answer one or two items.",
  );
export type CheckinScores = z.infer<typeof checkinSchema>;
export const signalSchema = z
  .object({
    idleSeconds: z.number().int().min(0).max(86400),
    tabBlurs: z.number().int().min(0).max(1000),
    scrollReversals: z.number().int().min(0).max(1000),
  })
  .strict();
export type ActivitySignals = z.infer<typeof signalSchema>;
export const densityReasons = [
  "high_workload",
  "raised_workload",
  "low_workload",
  "idle",
  "switching",
  "reversals",
  "steady",
] as const;
export type DensityReason = (typeof densityReasons)[number];
export const densityExplanations: Record<DensityReason, string> = {
  high_workload:
    "A rating of 5, or two ratings of at least 4, suggests trying Minimal.",
  raised_workload: "A rating of 3 or 4 suggests trying Reduced.",
  low_workload: "Your recent ratings are 1 or 2, so Full is suggested.",
  idle: "No interaction for two minutes suggests trying Reduced. Quiet reading can look like inactivity.",
  switching:
    "Three or more returns away from the tab in five minutes suggests trying Reduced.",
  reversals:
    "Six or more scroll direction changes in five minutes suggests trying Reduced. Rereading can be intentional.",
  steady: "No recent workload or activity rule suggests reducing the layout.",
};
export const ADAPTIVE_RULE_VERSION = "density-v1";
/** Rules describe UI suggestions, never a diagnosis or an attention score. */
export function recommendDensity(
  signals: ActivitySignals,
  scores?: CheckinScores,
) {
  const values = Object.values(scores ?? {});
  if (
    values.some((value) => value === 5) ||
    values.filter((value) => value >= 4).length >= 2
  )
    return { density: "minimal" as const, reason: "high_workload" as const };
  if (values.some((value) => value >= 3))
    return { density: "reduced" as const, reason: "raised_workload" as const };
  if (signals.idleSeconds >= 120)
    return { density: "reduced" as const, reason: "idle" as const };
  if (signals.tabBlurs >= 3)
    return { density: "reduced" as const, reason: "switching" as const };
  if (signals.scrollReversals >= 6)
    return { density: "reduced" as const, reason: "reversals" as const };
  return {
    density: "full" as const,
    reason: values.length ? ("low_workload" as const) : ("steady" as const),
  };
}

export interface PacingState {
  lastTick: number;
  checkinMs: number;
  focusMs: number;
}
/** Count only visible study time with interaction in the last two minutes. */
export function advancePacing(
  state: PacingState,
  now: number,
  lastActivity: number,
  active: boolean,
): PacingState {
  const elapsed = active
    ? Math.max(0, Math.min(now, lastActivity + 120000) - state.lastTick)
    : 0;
  return {
    lastTick: now,
    checkinMs: state.checkinMs + elapsed,
    focusMs: state.focusMs + elapsed,
  };
}
