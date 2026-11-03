import { z } from "zod";
import { conditionSchema, type Condition } from "@/lib/condition";

export const studyConfigSchema = z
  .object({
    title: z
      .string()
      .trim()
      .max(160)
      .default("FocusFlow reading and task study"),
    consentText: z.string().trim().max(20000).default(""),
    researcherContact: z.string().trim().max(1000).default(""),
    retentionDays: z.number().int().min(1).max(3650).nullable().default(null),
    withdrawalPolicy: z.string().trim().max(5000).default(""),
    withdrawalAction: z.enum(["delete", "retain"]).nullable().default(null),
    enrollmentOpen: z.boolean().default(false),
  })
  .strict();
export type StudyConfig = z.infer<typeof studyConfigSchema> & {
  version: number;
};
export const studyReceiptSchema = studyConfigSchema.extend({
  version: z.number().int().nonnegative(),
});
export function consentReady(config: z.infer<typeof studyConfigSchema>) {
  return !!(
    config.title &&
    config.consentText.length >= 30 &&
    config.researcherContact &&
    config.retentionDays &&
    config.withdrawalPolicy.length >= 10 &&
    config.withdrawalAction
  );
}
export const consentInputSchema = z
  .object({
    action: z.enum(["consent", "rejoin"]).default("consent"),
    version: z.number().int().positive(),
    agreed: z.literal(true),
    adult: z.literal(true),
    sharing: z.literal(true),
  })
  .strict();
export const tlxItems = [
  "mentalDemand",
  "physicalDemand",
  "temporalDemand",
  "performance",
  "effort",
  "frustration",
] as const;
export type TlxItem = (typeof tlxItems)[number];
const rating = z.number().int().min(0).max(100).multipleOf(5);
export const tlxSchema = z
  .object({
    mentalDemand: rating,
    physicalDemand: rating,
    temporalDemand: rating,
    performance: rating,
    effort: rating,
    frustration: rating,
  })
  .strict();
export type TlxRatings = z.infer<typeof tlxSchema>;
export function rawTlx(ratings: TlxRatings) {
  const values = tlxSchema.parse(ratings);
  return (
    Math.round(
      (tlxItems.reduce((sum, item) => sum + values[item], 0) / 6) * 100,
    ) / 100
  );
}
export const tlxLabels: Record<
  TlxItem,
  { title: string; question: string; low: string; high: string }
> = {
  mentalDemand: {
    title: "Mental demand",
    question: "How much mental activity did the session require?",
    low: "Very low",
    high: "Very high",
  },
  physicalDemand: {
    title: "Physical demand",
    question: "How much physical activity did the session require?",
    low: "Very low",
    high: "Very high",
  },
  temporalDemand: {
    title: "Time pressure",
    question: "How rushed did the pace of the session feel?",
    low: "Very low",
    high: "Very high",
  },
  performance: {
    title: "Performance",
    question: "How successful were you at what you set out to do?",
    low: "Perfect success",
    high: "Failure",
  },
  effort: {
    title: "Effort",
    question: "How hard did you work to achieve your result?",
    low: "Very low",
    high: "Very high",
  },
  frustration: {
    title: "Frustration",
    question: "How frustrated, stressed or discouraged did you feel?",
    low: "Very low",
    high: "Very high",
  },
};
export const startStudySchema = z
  .object({
    docId: z.string().uuid().nullable(),
    taskId: z.string().uuid().nullable(),
  })
  .strict()
  .refine(
    (value) => !!value.docId || !!value.taskId,
    "Choose a reading or task.",
  );
export type StudySession = {
  id: string;
  condition: Condition;
  docId: string | null;
  taskId: string | null;
  startedAt: string;
  endedAt: string | null;
  status: "active" | "assessment" | "completed" | "abandoned";
  tlx: TlxRatings | null;
  quizId: string | null;
  quizScore: number | null;
  quizSkipped: boolean;
};
export type StudyEnrollment = {
  consentVersion: number;
  assignedCondition: Condition | null;
  withdrawnAt: string | null;
  expiresAt: number;
};
export interface StudyStatus {
  serverNow: number;
  config: StudyConfig;
  receipt: StudyConfig | null;
  enrollment: StudyEnrollment | null;
  session: StudySession | null;
  participantId: string;
  researcher: boolean;
}
export const assignmentSchema = z
  .object({ participantId: z.string().uuid(), condition: conditionSchema })
  .strict();

/** Quote CSV fields and prevent spreadsheet formula execution, including leading whitespace. */
export function csvCell(value: unknown) {
  let text = value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function csvRows(rows: readonly (readonly unknown[])[]) {
  return (
    "\ufeff" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
