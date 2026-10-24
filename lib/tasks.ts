import { z } from "zod";

export const stepContentSchema = z
  .object({
    text: z.string().trim().min(1).max(1000),
    estMinutes: z.number().int().min(5).max(25),
  })
  .strict();
export const generatedPlanSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    steps: z.array(stepContentSchema).min(5).max(10),
  })
  .strict();
export const editablePlanSchema = generatedPlanSchema.extend({
  steps: z.array(stepContentSchema).min(1).max(20),
});
export const createTaskSchema = editablePlanSchema.extend({
  source: z.enum(["manual", "ai"]).default("manual"),
});
export const timeZoneSchema = z
  .string()
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid time zone.");
const revision = z.number().int().nonnegative();
const stepId = z.string().uuid();
const common = z.object({
  version: revision,
  timeZone: timeZoneSchema.default("UTC"),
});
export const taskMutationSchema = z.discriminatedUnion("action", [
  common
    .extend({
      action: z.literal("rename"),
      title: editablePlanSchema.shape.title,
    })
    .strict(),
  common
    .extend({ action: z.literal("add"), ...stepContentSchema.shape })
    .strict(),
  common
    .extend({ action: z.literal("edit"), stepId, ...stepContentSchema.shape })
    .strict(),
  common
    .extend({ action: z.literal("complete"), stepId, completed: z.boolean() })
    .strict(),
  common.extend({ action: z.literal("remove"), stepId }).strict(),
  common
    .extend({
      action: z.literal("reorder"),
      stepIds: z.array(stepId).min(1).max(20),
    })
    .strict(),
]);
export type StepContent = z.infer<typeof stepContentSchema>;
export type TaskPlan = z.infer<typeof editablePlanSchema>;
export type CreateTask = z.infer<typeof createTaskSchema>;
export type TaskMutation = z.infer<typeof taskMutationSchema>;
export interface TaskStep extends StepContent {
  id: string;
  completed: boolean;
  completedAt: string | null;
}
export interface StudyTask {
  id: string;
  title: string;
  source: "manual" | "ai";
  createdAt: string;
  version: number;
  steps: TaskStep[];
}
export interface DailyProgress {
  day: string;
  completed: number;
  goal: number;
}

export function progressOf(steps: Pick<TaskStep, "completed">[]) {
  const completed = steps.filter((step) => step.completed).length;
  return {
    completed,
    total: steps.length,
    fraction: steps.length ? completed / steps.length : 0,
  };
}
export function localDay(timeZone: string, now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === name)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}
export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
