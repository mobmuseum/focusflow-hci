export class DatabaseUnavailableError extends Error {
  readonly code = "DATABASE_UNAVAILABLE";
  constructor() {
    super("The database is temporarily unavailable. Please try again.");
    this.name = "DatabaseUnavailableError";
  }
}

/** Convert transport/time-limit failures without retaining provider details. */
export function databaseError(error: unknown): unknown {
  if (!error || typeof error !== "object") return error;
  const code = "code" in error ? error.code : undefined;
  const message = "message" in error ? error.message : undefined;
  if (
    (typeof code === "string" &&
      ([
        "ECONNRESET",
        "ECONNREFUSED",
        "ETIMEDOUT",
        "ENOTFOUND",
        "EAI_AGAIN",
        "EPIPE",
        "57014",
        "55P03",
        "57P01",
        "57P03",
        "53300",
      ].includes(code) ||
        code.startsWith("08"))) ||
    (typeof message === "string" &&
      [
        "Query read timeout",
        "timeout exceeded when trying to connect",
        "Connection terminated unexpectedly",
        "Connection terminated due to connection timeout",
        "Connection terminated",
      ].includes(message))
  )
    return new DatabaseUnavailableError();
  return error;
}
