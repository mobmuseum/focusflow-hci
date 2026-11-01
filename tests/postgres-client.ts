/** Test transport: exercise the production Postgres adapter against real Postgres
 * SQL in PGlite without a network connection or a developer's hosted database. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

type Queryable = Pick<PGlite, "query">;
const postgres = Object.assign(
  function createClient() {
    const engine = new PGlite();
    const ready = (async () => {
      await engine.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
      const migration = readFileSync(
        new URL(
          "../supabase/migrations/20261102000000_focusflow.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await engine.exec(migration);
      // Reapplying the initial migration must preserve existing tables.
      await engine.exec(migration);
    })();
    async function execute(
      connection: Queryable,
      text: string,
      values: unknown[] = [],
    ) {
      await ready;
      const result = await connection.query(text, values);
      return Object.assign(result.rows, {
        count: result.affectedRows ?? result.rows.length,
      });
    }
    function transport(connection: Queryable) {
      return Object.assign(
        (strings: TemplateStringsArray, ...values: unknown[]) =>
          execute(
            connection,
            strings.reduce(
              (text, part, index) => text + (index ? `$${index}` : "") + part,
              "",
            ),
            values,
          ),
        {
          unsafe: (text: string, values?: unknown[]) =>
            execute(connection, text, values),
        },
      );
    }
    return Object.assign(transport(engine), {
      async begin<T>(
        run: (connection: ReturnType<typeof transport>) => Promise<T>,
      ) {
        await ready;
        return engine.transaction((transaction) => run(transport(transaction)));
      },
      async end() {
        await ready;
        await engine.close();
      },
    });
  },
  { BigInt: {} },
);
export default postgres;
