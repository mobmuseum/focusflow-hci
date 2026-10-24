import { z } from "zod";

export const conditionSchema = z.enum(["focusflow", "baseline"]);
export type Condition = z.infer<typeof conditionSchema>;

/** The only place that translates a participant assignment into feature access. */
export function conditionPolicy(condition: Condition) {
  const enabled = condition === "focusflow";
  return {
    typography: enabled,
    bionic: enabled,
    lineFocus: enabled,
    simplify: enabled,
    decompose: enabled,
    momentum: enabled,
    timer: enabled,
    focusMode: enabled,
    checkins: enabled,
    adaptive: enabled,
    breaks: enabled,
    recovery: enabled,
  } as const;
}

export function initialCondition(
  value = process.env.DEFAULT_CONDITION,
): Condition {
  return conditionSchema.safeParse(value).data ?? "focusflow";
}
