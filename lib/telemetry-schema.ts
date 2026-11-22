import { z } from "zod";
import { conditionSchema } from "@/lib/condition";
import {
  checkinSchema,
  densitySchema,
  densityReasons,
  signalSchema,
} from "@/lib/adaptive-engine";
const id = z.string().uuid();
const entry = <T extends string, P extends z.ZodRawShape>(
  type: T,
  payload: P,
) =>
  z
    .object({
      id,
      type: z.literal(type),
      timestamp: z.string().datetime(),
      studySessionId: id.optional(),
      payload: z.object(payload).strict(),
    })
    .strict();
export const telemetryEventSchema = z.discriminatedUnion("type", [
  entry("auth_completed", {
    method: z.enum(["register", "password", "guest"]),
  }),
  entry("signed_out", {}),
  entry("page_viewed", {
    page: z.enum(["dashboard", "reader", "settings", "tasks", "study"]),
  }),
  entry("task_created", {
    taskId: id,
    source: z.enum(["manual", "ai"]),
    steps: z.number().int().min(1).max(20),
  }),
  entry("task_opened", { taskId: id }),
  entry("task_changed", {
    taskId: id,
    action: z.enum(["rename", "add", "edit", "remove", "reorder"]),
    steps: z.number().int().min(1).max(20),
  }),
  entry("step_completed", { taskId: id, stepId: id, completed: z.boolean() }),
  entry("decompose_requested", {
    characters: z.number().int().positive().max(16000),
  }),
  entry("decompose_completed", {
    steps: z.number().int().min(5).max(10),
    cached: z.boolean(),
  }),
  entry("decompose_failed", {
    code: z.enum([
      "unavailable",
      "rate_limit",
      "invalid",
      "network",
      "cancelled",
    ]),
  }),
  entry("task_brief_imported", {
    format: z.enum(["txt", "md", "pdf"]),
    characters: z.number().int().positive().max(16000),
  }),
  entry("task_draft_changed", {
    action: z.enum(["add", "edit", "remove", "reorder"]),
  }),
  entry("task_goal_changed", { goal: z.number().int().min(1).max(50) }),
  entry("task_action_failed", {
    action: z.enum(["create", "save", "import", "timer", "goal"]),
    code: z.enum([
      "network",
      "invalid",
      "conflict",
      "unavailable",
      "rate_limit",
    ]),
  }),
  entry("timer_changed", {
    taskId: id,
    stepId: id,
    action: z.enum(["start", "pause", "resume", "reset", "finish"]),
    durationMs: z.number().int().nonnegative(),
    remainingMs: z.number().int().nonnegative(),
  }),
  entry("focus_mode_changed", {
    enabled: z.boolean(),
    page: z.enum(["reader", "tasks"]),
    source: z.enum(["button", "escape", "navigation"]),
  }),
  entry("condition_changed", { condition: conditionSchema }),
  entry("settings_changed", {
    key: z.enum([
      "theme",
      "font",
      "fontSize",
      "lineHeight",
      "letterSpacing",
      "bionic",
      "intensity",
      "lineFocus",
      "granularity",
      "reset",
    ]),
    value: z.union([
      z.number().finite(),
      z.boolean(),
      z.enum([
        "light",
        "dark",
        "contrast",
        "atkinson",
        "dyslexic",
        "system",
        "sentence",
        "paragraph",
        "default",
      ]),
    ]),
  }),
  entry("document_imported", {
    docId: id,
    format: z.enum(["paste", "txt", "md", "pdf"]),
    characters: z.number().int().nonnegative(),
    paragraphs: z.number().int().nonnegative(),
    sentences: z.number().int().nonnegative(),
    pages: z.number().int().nonnegative(),
  }),
  entry("import_failed", {
    format: z.enum(["paste", "txt", "md", "pdf"]),
    code: z.enum(["empty", "unsupported", "too_large", "parse", "network"]),
  }),
  entry("document_opened", { docId: id }),
  entry("reader_tools_toggled", { open: z.boolean() }),
  entry("reader_position_changed", {
    docId: id,
    index: z.number().int().nonnegative(),
    granularity: z.enum(["sentence", "paragraph"]),
    source: z.enum(["click", "keyboard", "scroll"]),
  }),
  entry("simplify_requested", {
    docId: id,
    characters: z.number().int().positive(),
  }),
  entry("simplify_completed", { docId: id, cached: z.boolean() }),
  entry("simplify_failed", {
    docId: id,
    code: z.enum([
      "unavailable",
      "rate_limit",
      "network",
      "cancelled",
      "invalid",
    ]),
  }),
  entry("simplify_original_toggled", { docId: id, visible: z.boolean() }),
  entry("simplify_reported", { docId: id }),
  entry("tab_visibility_changed", { visible: z.boolean() }),
  entry("adaptive_preferences_changed", {
    mode: z.enum(["manual", "automatic"]),
    density: densitySchema,
    checkins: z.boolean(),
    checkinMinutes: z.number().int().min(5).max(60),
    breaks: z.boolean(),
    breakMinutes: z.number().int().min(5).max(90),
    recovery: z.boolean(),
  }),
  entry("checkin_shown", { source: z.enum(["scheduled", "manual"]) }),
  entry("checkin_completed", { checkinId: id, scores: checkinSchema }),
  entry("checkin_skipped", {}),
  entry("adaptive_evaluated", {
    version: z.literal("density-v1"),
    signals: signalSchema,
    scores: checkinSchema.optional(),
    density: densitySchema,
    reason: z.enum(densityReasons),
    applied: z.boolean(),
  }),
  entry("density_changed", {
    density: densitySchema,
    source: z.enum(["manual", "automatic", "recommendation", "escape"]),
  }),
  entry("adaptive_action_failed", {
    action: z.enum(["preferences", "checkin"]),
    code: z.enum(["network", "unavailable"]),
  }),
  entry("break_prompt_shown", {
    activeMinutes: z.number().int().min(0).max(1440),
  }),
  entry("break_action", {
    action: z.enum(["start", "snooze", "dismiss", "return"]),
    durationSeconds: z.number().int().nonnegative().max(86400),
  }),
  entry("break_failed", { code: z.literal("unavailable") }),
  entry("recovery_shown", {
    docId: id,
    paragraphIndex: z.number().int().nonnegative(),
    sentenceIndex: z.number().int().nonnegative(),
    granularity: z.enum(["sentence", "paragraph"]),
    reason: z.enum(["break", "away"]),
  }),
  entry("recovery_action", {
    docId: id,
    action: z.enum(["resume", "previous", "dismiss", "original", "view"]),
  }),
  entry("summary_requested", { docId: id }),
  entry("summary_completed", { docId: id, cached: z.boolean() }),
  entry("summary_failed", {
    docId: id,
    code: z.enum(["network", "unavailable", "rate_limit", "cancelled"]),
  }),
  entry("study_activity", {
    tabId: id,
    active: z.boolean(),
    reason: z.enum([
      "active",
      "hidden",
      "blur",
      "idle",
      "break",
      "outside",
      "finish",
    ]),
  }),
  entry("workspace_condition_changed", {
    condition: z.enum(["focusflow", "baseline"]),
    source: z.enum(["study", "personal"]),
  }),
  entry("study_session_changed", { action: z.enum(["start", "finish"]) }),
  entry("study_consent_changed", {
    action: z.enum(["consent", "withdraw", "rejoin"]),
    version: z.number().int().nonnegative(),
  }),
  entry("study_tlx_submitted", {}),
  entry("study_quiz_changed", {
    action: z.enum([
      "request",
      "submit",
      "skip",
      "generate",
      "approve",
      "save",
      "reject",
      "reuse",
    ]),
    quizId: id,
  }),
  entry("study_researcher_action", {
    action: z.enum([
      "config",
      "assign",
      "export",
      "close_session",
      "delete_session",
      "save_quiz_library",
      "import_quiz_library",
      "delete_quiz_library",
      "upload_study_reading",
      "import_quiz_questions",
      "download_users_template",
    ]),
  }),
  entry("study_users_import", {
    action: z.enum(["preview", "create"]),
    format: z.enum(["csv", "xlsx"]),
    count: z.number().int().min(1).max(100),
  }),
  entry("study_reading_selected", { readingId: id }),
]);
export type TelemetryEvent = z.infer<typeof telemetryEventSchema>;
export type EventType = TelemetryEvent["type"];
export type EventPayload<T extends EventType> = Extract<
  TelemetryEvent,
  { type: T }
>["payload"];
export const telemetryBatchSchema = z
  .object({ events: z.array(telemetryEventSchema).min(1).max(40) })
  .strict();
