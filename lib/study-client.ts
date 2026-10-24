"use client";
export class StudyRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function studyRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(method === "GET" ? 10000 : 30000),
  });
  if (!response.ok) {
    let message = "The study action could not be completed. Try again.";
    try {
      const result = (await response.json()) as { error?: unknown };
      if (typeof result.error === "string") message = result.error;
    } catch {
      /* Use safe fallback. */
    }
    throw new StudyRequestError(message, response.status);
  }
  return response.json() as Promise<T>;
}
