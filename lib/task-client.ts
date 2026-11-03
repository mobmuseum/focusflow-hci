"use client";
import { workspaceHeaders } from "@/lib/condition";
export class TaskRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function taskRequest<T>(
  url: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      ...workspaceHeaders(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok)
    throw new TaskRequestError(
      typeof data.error === "string"
        ? data.error
        : "This action could not be saved. Please try again.",
      response.status,
    );
  return data as T;
}
export function taskErrorCode(
  error: unknown,
): "network" | "invalid" | "conflict" | "unavailable" | "rate_limit" {
  if (!(error instanceof TaskRequestError)) return "network";
  return error.status === 409
    ? "conflict"
    : error.status === 429
      ? "rate_limit"
      : error.status === 503
        ? "unavailable"
        : "invalid";
}
export function taskErrorMessage(error: unknown) {
  return error instanceof TaskRequestError
    ? error.message
    : "Check your connection and try again. Your changes have not been saved.";
}
