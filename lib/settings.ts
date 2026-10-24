import { z } from "zod";
export const settingsSchema = z
  .object({
    theme: z.enum(["light", "dark", "contrast"]).default("light"),
    font: z.enum(["atkinson", "dyslexic", "system"]).default("atkinson"),
    fontSize: z.number().min(16).max(32).default(19),
    lineHeight: z.number().min(1.5).max(2.4).default(1.8),
    letterSpacing: z.number().min(0).max(2).default(0.25),
    bionic: z.boolean().default(false),
    intensity: z.number().min(0.1).max(0.8).default(0.45),
    lineFocus: z.boolean().default(false),
    granularity: z.enum(["sentence", "paragraph"]).default("paragraph"),
  })
  .strict();
export type ReaderSettings = z.infer<typeof settingsSchema>;
export const defaultSettings: ReaderSettings = settingsSchema.parse({});
