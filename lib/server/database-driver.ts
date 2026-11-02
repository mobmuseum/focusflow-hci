import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Pool, types, type PoolClient } from "pg";
import { attachDatabasePool } from "@vercel/functions/db-connections";
import { migrateDatabase } from "./migrations.ts";
import { databaseSsl } from "./database-ssl.ts";
import { databaseError } from "./database-error.ts";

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
  const parsed = new URL(url);
  const pool = new Pool({
    // Parse explicitly: pg's connectionString SSL parameters can replace its ssl object.
    host: parsed.hostname.replace(/^\[|\]$/g, ""),
    port: Number(parsed.port || 5432),
    database: decodeURIComponent(parsed.pathname.slice(1) || "postgres"),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 5000,
    query_timeout: 10000,
    allowExitOnIdle: true,
    keepAlive: true,
    application_name: "focusflow",
    ssl: databaseSsl(url, process.env.DATABASE_SSL_CA),
    types: {
      getTypeParser(oid, format) {
        if (oid === 20 && format !== "binary")
          return (value: string) => {
            const number = Number(value);
            if (!Number.isSafeInteger(number))
              throw new Error("Database integer exceeds the supported range.");
            return number;
          };
        return types.getTypeParser(oid, format);
      },
    },
  });
  // Idle failures are handled by pg removing the failed client. Never log its raw error.
  pool.on("error", () => {});
  if (process.env.VERCEL) attachDatabasePool(pool);
  const context = new AsyncLocalStorage<PoolClient>();

  async function query(text: string, values: Parameter[]) {
    const transaction = context.getStore();
    if (transaction) return transaction.query<Row>(postgresQuery(text), values);
    const connection = await pool.connect().catch((error: unknown) => {
      throw databaseError(error);
    });
    let failed = false;
    try {
      return await connection.query<Row>(postgresQuery(text), values);
    } catch (error) {
      failed = true;
      throw databaseError(error);
    } finally {
      // Discard timed-out/broken sockets rather than poisoning subsequent requests.
      connection.release(failed);
    }
  }
  return {
    prepare(text) {
      return {
        async get(...args) {
          return (await query(text, args)).rows[0];
        },
        async all(...args) {
          return (await query(text, args)).rows;
        },
        async run(...args) {
          return { changes: (await query(text, args)).rowCount ?? 0 };
        },
      };
    },
    async transaction(run) {
      if (context.getStore()) return run();
      const connection = await pool.connect().catch((error: unknown) => {
        throw databaseError(error);
      });
      let failed = false;
      try {
        await connection.query("BEGIN");
        // Transaction-local limits survive transaction pooling without leaking to another client.
        await connection.query("SET LOCAL statement_timeout = '10s'");
        await connection.query("SET LOCAL lock_timeout = '5s'");
        await connection.query(
          "SET LOCAL idle_in_transaction_session_timeout = '15s'",
        );
        await connection.query("SELECT pg_advisory_xact_lock(620417580)");
        const result = await context.run(connection, run);
        await connection.query("COMMIT");
        return result;
      } catch (error) {
        // Close failed transaction connections even if rollback itself fails or times out.
        failed = true;
        try {
          await connection.query("ROLLBACK");
        } catch {
          /* Discard below. */
        }
        throw databaseError(error);
      } finally {
        connection.release(failed);
      }
    },
    async close() {
      await pool.end();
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
