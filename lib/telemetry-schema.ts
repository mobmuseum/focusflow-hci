import { z } from "zod";
import { conditionSchema } from "@/lib/condition";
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
      payload: z.object(payload).strict(),
    })
    .strict();
export const telemetryEventSchema = z.discriminatedUnion("type", [
  entry("auth_completed", {
    method: z.enum(["register", "password", "guest"]),
  }),
  entry("signed_out", {}),
  entry("page_viewed", {
    page: z.enum(["dashboard", "reader", "settings", "tasks"]),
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
