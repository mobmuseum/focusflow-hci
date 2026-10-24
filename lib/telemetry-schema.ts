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
  entry("page_viewed", { page: z.enum(["dashboard", "reader", "settings"]) }),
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
