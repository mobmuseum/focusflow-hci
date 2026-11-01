import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { migrateDatabase } from "./migrations.ts";

export type Row = Record<string, string | number | boolean | null>;
export type Parameter = string | number | null;
export interface Statement {
  get(...parameters: Parameter[]): Promise<Row | undefined>;
  all(...parameters: Parameter[]): Promise<Row[]>;
  run(...parameters: Parameter[]): Promise<{ changes: number }>;
}
export interface Database {
  prepare(query: string): Statement;
  transaction<T>(run: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Keep local async transactions isolated, including queries from other requests. */
export function sqliteDatabase(connection: DatabaseSync): Database {
  const context = new AsyncLocalStorage<boolean>();
  let tail = Promise.resolve();
  async function exclusive<T>(run: () => T | Promise<T>): Promise<T> {
    if (context.getStore()) return run();
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((done) => {
      release = done;
    });
    await previous;
    try {
      return await context.run(true, run);
    } finally {
      release();
    }
  }
  return {
    prepare(query) {
      const statement = connection.prepare(query);
      return {
        get: (...args) =>
          exclusive(() => statement.get(...args) as Row | undefined),
        all: (...args) => exclusive(() => statement.all(...args) as Row[]),
        run: (...args) =>
          exclusive(() => ({
            changes: Number(statement.run(...args).changes),
          })),
      };
    },
    transaction(run) {
      // Existing transaction owns the connection and rolls back the entire operation.
      if (context.getStore()) return run();
      return exclusive(async () => {
        connection.exec("BEGIN IMMEDIATE");
        try {
          const result = await run();
          connection.exec("COMMIT");
          return result;
        } catch (error) {
          connection.exec("ROLLBACK");
          throw error;
        }
      });
    },
    async close() {
      await exclusive(() => connection.close());
    },
  };
}

/** Queries are application constants; values always travel as bound parameters. */
export function postgresQuery(query: string): string {
  let index = 0;
  // Preserve SQL literals and quoted identifiers while replacing placeholders.
  return query.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?/g, (token) =>
    token === "?" ? `$${++index}` : token,
  );
}

export function postgresDatabase(url: string): Database {
  const client = postgres(url, {
    max: 1,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: process.env.DATABASE_SSL_CA
      ? {
          rejectUnauthorized: true,
          ca: process.env.DATABASE_SSL_CA.replace(/\\n/g, "\n"),
        }
      : "verify-full",
    // Millisecond timestamps exceed int4; safe for all app dates and counters.
    types: { bigint: postgres.BigInt },
    onnotice: () => {},
  });
  const context = new AsyncLocalStorage<postgres.TransactionSql>();
  async function query(text: string, values: Parameter[]) {
    const rows = await (context.getStore() ?? client).unsafe(
      postgresQuery(text),
      values,
    );
    // bigint values are bounded millisecond timestamps, never arbitrary identifiers.
    return Object.assign(
      rows.map(
        (row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              typeof value === "bigint" ? Number(value) : value,
            ]),
          ) as Row,
      ),
      { count: rows.count },
    );
  }
  return {
    prepare(text) {
      return {
        async get(...args) {
          return (await query(text, args))[0];
        },
        async all(...args) {
          return [...(await query(text, args))];
        },
        async run(...args) {
          return { changes: (await query(text, args)).count };
        },
      };
    },
    async transaction(run) {
      if (context.getStore()) return run();
      return (await client.begin(async (transaction) => {
        // Preserve SQLite's serialized read/modify/write behavior across instances.
        // The study is small; use one transaction lock rather than unsafe lost updates.
        await transaction`SELECT pg_advisory_xact_lock(620417580)`;
        return context.run(transaction, run);
      })) as Awaited<ReturnType<typeof run>>;
    },
    async close() {
      await client.end({ timeout: 5 });
    },
  };
}

export function openDatabase(): Database {
  if (process.env.DATABASE_URL)
    return postgresDatabase(process.env.DATABASE_URL);
  if (process.env.VERCEL)
    throw new Error(
      "Set DATABASE_URL to the Supabase transaction pooler URL before deploying.",
    );
  const path = process.env.FOCUSFLOW_DB_PATH ?? ".data/focusflow.sqlite";
  if (path !== ":memory:")
    mkdirSync(dirname(resolve(path)), { recursive: true });
  // SQLite is loaded only for local development, never on the hosted Postgres path.
  const { DatabaseSync: SQLite } = createRequire(import.meta.url)(
    "node:sqlite",
  ) as typeof import("node:sqlite");
  const connection = new SQLite(path);
  connection.exec("PRAGMA busy_timeout = 5000;");
  connection.exec(readFileSync(resolve("lib/server/schema.sql"), "utf8"));
  migrateDatabase(connection);
  return sqliteDatabase(connection);
}
