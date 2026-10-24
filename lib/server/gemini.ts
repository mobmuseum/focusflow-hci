import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { APICallError } from "ai";
import { HttpError } from "@/lib/server/http";
export function geminiConfiguration(
  purpose: "plan" | "summary" | "quiz" = "plan",
) {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!apiKey)
    throw new HttpError(
      503,
      purpose === "quiz"
        ? "AI quiz drafting is unavailable. Researchers can write questions manually."
        : purpose === "summary"
          ? "AI takeaways are unavailable right now. You can still resume reading."
          : "AI planning is unavailable right now. You can still create a plan manually.",
    );
  const id =
    process.env.GOOGLE_GENERATIVE_AI_MODEL?.trim() || "gemini-3.5-flash-lite";
  return {
    id: `google:${id}`,
    model: createGoogleGenerativeAI({ apiKey })(id),
    providerOptions: id.startsWith("gemini-3")
      ? { google: { thinkingConfig: { thinkingLevel: "low" } } }
      : undefined,
  };
}
export function safeGenerationError(
  error: unknown,
  purpose: "plan" | "summary" | "quiz" = "plan",
) {
  if (APICallError.isInstance(error) && error.statusCode === 429)
    return new HttpError(
      429,
      purpose === "quiz"
        ? "Google AI Studio's usage limit has been reached. Try later or write questions manually."
        : purpose === "summary"
          ? "Google AI Studio's usage limit has been reached. Try again later or resume reading."
          : "Google AI Studio's usage limit has been reached. Try again later or create a plan manually.",
    );
  return new HttpError(
    503,
    purpose === "quiz"
      ? "AI could not return a complete quiz. Try again or write questions manually."
      : purpose === "summary"
        ? "AI could not return complete takeaways. Try again or resume reading."
        : "AI could not return a complete plan. Try again or create a plan manually.",
  );
}
