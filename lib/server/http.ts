import "server-only";
import { DatabaseUnavailableError } from "./database-error.ts";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host"))
    throw new HttpError(403, "This request must come from FocusFlow.");
}
export async function readJson(
  request: Request,
  maxBytes = 65536,
): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes)
    throw new HttpError(413, "The request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "A request body is required.");
  let size = 0;
  const decoder = new TextDecoder();
  let body = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "The request is too large.");
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(body + decoder.decode());
  } catch {
    throw new HttpError(400, "Invalid request.");
  }
}
export function apiError(error: unknown) {
  if (error instanceof DatabaseUnavailableError)
    return Response.json(
      {
        error:
          "Your workspace could not connect right now. Please try again shortly.",
      },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  if (error instanceof HttpError)
    return Response.json({ error: error.message }, { status: error.status });
  return Response.json(
    { error: "The request could not be completed. Please try again." },
    { status: 400 },
  );
}
