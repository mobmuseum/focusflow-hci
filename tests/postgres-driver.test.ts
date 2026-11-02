import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { PoolConfig } from "pg";

const state = vi.hoisted(() => ({
  options: {} as PoolConfig,
  connect: vi.fn(),
  end: vi.fn(),
  on: vi.fn(),
  attach: vi.fn(),
}));
vi.mock("pg", () => ({
  Pool: class {
    constructor(options: PoolConfig) {
      state.options = options;
    }
    connect = state.connect;
    end = state.end;
    on = state.on;
  },
  types: { getTypeParser: () => (value: string) => value },
}));
vi.mock("@vercel/functions/db-connections", () => ({
  attachDatabasePool: state.attach,
}));

import { postgresDatabase } from "@/lib/server/database-driver";
import { DatabaseUnavailableError } from "@/lib/server/database-error";
import { apiError } from "@/lib/server/http";

const url =
  "postgresql://reader:p%40ss%3Aword@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=no-verify";
const client = () => ({
  query: vi.fn().mockResolvedValue({ rows: [{ value: 1 }], rowCount: 1 }),
  release: vi.fn(),
});
beforeEach(() => {
  vi.clearAllMocks();
  state.connect.mockReset();
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("DATABASE_SSL_CA", "");
});
afterEach(() => vi.unstubAllEnvs());

it("bounds pool waits and queries, preserves TLS, and decodes only URL credentials", async () => {
  const db = postgresDatabase(url);
  expect(state.options).toMatchObject({
    host: "aws-0-eu-west-1.pooler.supabase.com",
    port: 6543,
    user: "reader",
    password: "p@ss:word",
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 5000,
    query_timeout: 10000,
    ssl: { rejectUnauthorized: true },
  });
  expect(state.options.connectionString).toBeUndefined();
  const parser = state.options.types!.getTypeParser(20, "text");
  expect(parser("1793560000000")).toBe(1793560000000);
  expect(() => parser("9007199254740993")).toThrow("supported range");
  await db.close();
});

it("discards a timed-out socket so the next request can recover", async () => {
  const broken = client(),
    recovered = client();
  broken.query.mockRejectedValueOnce(new Error("Query read timeout"));
  state.connect.mockResolvedValueOnce(broken).mockResolvedValueOnce(recovered);
  const db = postgresDatabase(url);
  await expect(db.prepare("SELECT 1").get()).rejects.toBeInstanceOf(
    DatabaseUnavailableError,
  );
  expect(broken.release).toHaveBeenCalledWith(true);
  expect(await db.prepare("SELECT 1").get()).toEqual({ value: 1 });
  expect(recovered.release).toHaveBeenCalledWith(false);
});

it("keeps nested transaction queries on one client and releases after rollback failure", async () => {
  const connection = client();
  connection.query.mockImplementation(async (text: string) => {
    if (text === "SELECT $1")
      throw Object.assign(new Error("private provider details"), {
        code: "ECONNRESET",
      });
    if (text === "ROLLBACK") throw new Error("Rollback transport failure");
    return { rows: [], rowCount: 0 };
  });
  state.connect.mockResolvedValueOnce(connection);
  const db = postgresDatabase(url);
  await expect(
    db.transaction(() => db.transaction(() => db.prepare("SELECT ?").get(1))),
  ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  expect(state.connect).toHaveBeenCalledTimes(1);
  expect(connection.query.mock.calls.map(([text]) => text)).toEqual([
    "BEGIN",
    "SET LOCAL statement_timeout = '10s'",
    "SET LOCAL lock_timeout = '5s'",
    "SET LOCAL idle_in_transaction_session_timeout = '15s'",
    "SELECT pg_advisory_xact_lock(620417580)",
    "SELECT $1",
    "ROLLBACK",
  ]);
  expect(connection.release).toHaveBeenCalledExactlyOnceWith(true);
});

it("returns a retryable response without exposing transport details", async () => {
  state.connect.mockRejectedValueOnce(
    Object.assign(new Error("private connection credentials"), {
      code: "ECONNRESET",
    }),
  );
  const db = postgresDatabase(url);
  try {
    await db.prepare("SELECT 1").get();
    throw new Error("Expected connection failure");
  } catch (error) {
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    const response = apiError(error);
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(await response.text()).not.toContain(
      "private connection credentials",
    );
  }
});

it("attaches Vercel pool lifecycle management only when hosted", () => {
  postgresDatabase(url);
  expect(state.attach).not.toHaveBeenCalled();
  vi.stubEnv("VERCEL", "1");
  postgresDatabase(url);
  expect(state.attach).toHaveBeenCalledOnce();
});
