# Deploy FocusFlow to Vercel with Supabase

FocusFlow uses Supabase **Postgres as its hosted database**. Sign-in continues to use the app's existing scrypt passwords, hashed sessions and HttpOnly cookies. Supabase Auth and Storage are not required. Uploaded files are parsed in the browser; extracted reading content is stored in Postgres. Gemini calls remain server-side.

## 1. Create the database

1. Create a new, empty Supabase project and save its database password securely.
2. In its SQL Editor, run [the initial migration](../supabase/migrations/20261102000000_focusflow.sql). It creates all app/study tables, including the changes from local schema versions 2 and 3. It enables RLS and removes `anon`/`authenticated` access. Run it as the default database owner, `postgres`.
   Then run [the study rejoin migration](../supabase/migrations/20261103000000_study_rejoin.sql), [the quiz library migration](../supabase/migrations/20261104000000_quiz_library.sql), and [the prepared readings migration](../supabase/migrations/20261104010000_shared_study_readings.sql). Existing installations also need these before deploying the corresponding features. They preserve withdrawal history and add the private researcher library with directly approved shared readings. All migrations can be rerun safely.
3. Open **Connect → Transaction pooler** and copy the URI. Use the dashboard's actual host and region. It normally uses port **6543** and username `postgres.<project-ref>`.
4. Replace the password placeholder. URL-encode special password characters; do not encode the entire connection string.

Example shape, with placeholders only:

```dotenv
DATABASE_URL=postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@POOLER_HOST:6543/postgres
```

The server uses `pg` (node-postgres), one connection per warm instance, unnamed parameterized queries and certificate verification. Queries on a connection are serialized; each transaction reserves its own client and always releases it. Pool/connection waits are limited to five seconds, query calls to ten seconds, and idle pooled sockets close after five seconds. Failed sockets are discarded. Vercel's `attachDatabasePool` also handles idle connections before an instance suspends. Transaction-local statement, lock and idle limits prevent abandoned transactions from holding the study lock indefinitely. These settings follow [Supabase's connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres) and [Vercel's pool-management guidance](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#attachdatabasepool).

Supabase database/pooler hosts automatically use the bundled public **Supabase Root 2021 CA**, valid from April 2021 until April 2031. The certificate is included in the server source so local Node scripts and Vercel functions use the same trust anchor; its download source is documented in `lib/server/supabase-ca.ts`. Other hosts retain system trust. If Supabase rotates the certificate or your project requires a different CA, download the certificate from Supabase's database settings and set `DATABASE_SSL_CA` to its PEM text (literal `\n` line separators are supported). Keep TLS verification enabled.

All data access goes through authenticated Next.js server code. Because FocusFlow uses its own account/session system, its user IDs are not Supabase Auth IDs; `auth.uid()` policies would not establish app ownership. The server's database owner bypasses RLS, so application ownership checks remain required. Browser roles have no table access. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 2. Verify the connection locally

Add `DATABASE_URL` to the ignored `.env.local` file, preserving your existing Gemini key. Restart the development server after editing environment variables.

```sh
npm run db:check
npm run dev
```

`db:check` checks connectivity, required columns, eight simultaneous parameterized queries and a transaction without printing credentials or reading account/document content. This catches pooler failures that a single query misses. Failures include an allowlisted error code and a fixed explanation: certificate trust, password authentication, missing tables/columns, permissions or network errors. Raw provider errors, SQL and parameters remain excluded. `SELF_SIGNED_CERT_IN_CHAIN` means certificate trust failed; the bundled Supabase CA resolves this for the standard pooler. Check a configured `DATABASE_SSL_CA` override if that error persists. Register a test account, import a reading, save a task and reload. You should see the corresponding records in Supabase.

The hosted database starts empty. Existing SQLite records are **not copied automatically**; the local database remains intact. If you need existing accounts, documents or consented study records moved, complete a deliberate data migration before using the hosted deployment. Device-profile cookies belong to their original browser origin, so a localhost device profile will not automatically sign in on the hosted domain.

Leave `DATABASE_URL` empty to return to local SQLite. Unit tests and browser tests explicitly isolate themselves from the hosted URL, including when `.env.local` contains one.

## 3. Deploy to Vercel

Push these changes to your Git repository, then import that repository in Vercel. Use:

| Setting          | Value             |
| ---------------- | ----------------- |
| Framework preset | Next.js           |
| Root directory   | Repository root   |
| Node.js          | 24.x              |
| Install command  | `npm ci`          |
| Build command    | `npm run build`   |
| Output directory | Framework default |

The repository pins Node 24 and includes `vercel.json` with 60-second API functions, daily study cleanup and **Dublin (`dub1`)** as the function region, matching the current Supabase `eu-west-1` database. Keep functions close to the database; update the region if the database moves. Vercel's [Node version settings](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) should match the repository. No static export is used; the app requires server functions.

Set these Vercel environment variables **before deploying**:

| Variable                       | Value                                                        |
| ------------------------------ | ------------------------------------------------------------ |
| `DATABASE_URL`                 | Supabase transaction-pooler URI from step 1; required        |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Your existing AI Studio key; optional, enables AI features   |
| `GOOGLE_GENERATIVE_AI_MODEL`   | `gemini-3.5-flash-lite`, or your selected supported model    |
| `DEFAULT_CONDITION`            | `focusflow` or `baseline` for new profiles                   |
| `ALLOW_CONDITION_SWITCH`       | `false` for the deployed study                               |
| `AUTH_COOKIE_SECURE`           | `true` (Vercel enforces this automatically as well)          |
| `CRON_SECRET`                  | A securely generated random secret of at least 32 characters |
| `DATABASE_SSL_CA`              | Optional Supabase PEM root certificate if needed             |

Set production variables for Production. Use a **separate Supabase project/database for Preview** so previews cannot modify production study data. Never prefix database credentials, the AI key or the cron secret with `NEXT_PUBLIC_`. Do not add `FOCUSFLOW_DB_PATH` to Vercel; hosted requests require `DATABASE_URL` and never fall back to SQLite.

Deploy and use Vercel's returned HTTPS URL. Environment-variable changes require a new deployment. This checkout does not create a Supabase project, apply SQL to a hosted database or publish to Vercel by itself.

## 4. Verify the hosted app

1. Register and sign in using an account created in the hosted database. Verify the session cookie is Secure and HttpOnly.
2. Import a short document, change preferences, create/edit a task, sign out, sign in and reload. Verify persistence.
3. Confirm one account cannot open another account's document or task URL.
4. Test AI generation if the Gemini key is configured. Baseline must continue to block scaffolds and AI at the API boundary.
5. Register the researcher account in the hosted app, then run the following locally with `.env.local` pointing at the **same** Supabase database:

   ```sh
   node scripts/researcher.mjs grant researcher@example.edu
   ```

6. Review and publish the consent/privacy configuration before opening enrollment. It remains a closed draft by default. Review hosting/data-processor wording for the actual deployment.
7. Verify the daily cron in Vercel's project settings. `/api/cron/study-cleanup` rejects requests without the matching bearer secret. Vercel supplies `Authorization: Bearer <CRON_SECRET>` automatically. The schedule is daily at 00:00 UTC; actual execution precision depends on your plan. See [Vercel cron management](https://vercel.com/docs/cron-jobs/manage-cron-jobs).

For an explicit cleanup from your workstation, use `npm run study:cleanup` with the correct database configured. Cleanup removes expired consented study records and shared quiz excerpts; personal documents/tasks remain intact. Downloaded research exports still require researcher-managed retention.

## Validation and limits

```sh
npm run lint
npm run typecheck
npm test
npm run test:postgres
npm run test:e2e
npm run build
```

`test:postgres` runs the existing tests and the production query/transaction adapter against embedded Postgres (PGlite), applies the actual migration twice and checks denial of browser-role access. It does not test Supabase network/TLS or the transaction-pooler handshake; `db:check` and a hosted smoke test complete that verification. The normal suite retains SQLite coverage. Playwright uses a separate SQLite database and a separate dev build directory.

Transactions take one database advisory lock to preserve the previous serialized read/modify/write behavior across Vercel instances. This favors correctness for a small course study; larger workloads may need narrower locks and query optimization.

The original Postgres.js transport passed sequential checks but a live probe reproduced hanging concurrent reads through the shared transaction pooler. Supabase [documents the pipelining limitation](https://supabase.com/docs/guides/database/postgres-js). The replacement `pg` adapter passed the same live probe, including a transaction. SSR identity reads are reused within the request, and routine retention checks avoid the write lock when nothing has expired. A new deployment is required to replace already-running functions; changing only environment variables cannot update the driver. Sign-in requests time out after 30 seconds and permit retry; transient database failures return HTTP 503 without provider details.

Vercel imposes a [4.5 MB function request/response payload limit](https://vercel.com/docs/functions/limitations). A PDF's original file size is not its API payload because extraction happens in the browser. Very large extracted text or exports can still exceed the hosted limit even within the app's local import limits; split unusually large documents/exports before deployment use. Streaming/chunked document delivery would be a separate change for larger material.
