/** Test pg transport: production adapter + real Postgres SQL, without hosted data. */
import { PGlite } from "@electric-sql/pglite";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";

export const types = { getTypeParser: () => (value: string) => value };

export class Pool extends EventEmitter {
  private engine = new PGlite();
  private available = Promise.resolve();
  private ready = (async () => {
    await this.engine.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
    const migration = readFileSync(
      new URL(
        "../supabase/migrations/20261102000000_focusflow.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await this.engine.exec(migration);
    await this.engine.exec(migration);
    const rejoinMigration = readFileSync(
      new URL(
        "../supabase/migrations/20261103000000_study_rejoin.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await this.engine.exec(rejoinMigration);
    await this.engine.exec(rejoinMigration);
    const libraryMigration = readFileSync(
      new URL(
        "../supabase/migrations/20261104000000_quiz_library.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await this.engine.exec(libraryMigration);
    await this.engine.exec(libraryMigration);
    const readingsMigration = readFileSync(
      new URL(
        "../supabase/migrations/20261104010000_shared_study_readings.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await this.engine.exec(readingsMigration);
    await this.engine.exec(readingsMigration);
  })();

  async connect() {
    const previous = this.available;
    let unlock!: () => void;
    this.available = new Promise<void>((done) => {
      unlock = done;
    });
    await previous;
    await this.ready;
    let released = false;
    return {
      query: async (text: string, values: unknown[] = []) => {
        if (released) throw new Error("Cannot query a released client.");
        const result = await this.engine.query(text, values);
        return {
          rows: result.rows,
          rowCount: result.affectedRows ?? result.rows.length,
        };
      },
      release() {
        if (released) throw new Error("Client released twice.");
        released = true;
        unlock();
      },
    };
  }

  async end() {
    await this.available;
    await this.ready;
    await this.engine.close();
  }
}
