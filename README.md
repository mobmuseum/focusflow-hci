# FocusFlow

A neuroinclusive university reading and task app and controlled-study instrument. This checkout implements **Phases 0–2**. The current source of truth is [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Run locally

Use **Node 24** (minimum 22.13; SQLite is built into Node). From the repository directory:

```sh
npm install
npm run dev
```

Open `http://localhost:3000`. On Windows PowerShell where script execution is restricted, use `npm.cmd` in place of `npm`. No database service, credentials, or seed command is needed. Register a local account, sign in, or choose **Continue on this device**. The device-only profile remains accessible through its cookie for 30 days; signing out of a device-only profile ends access to it.

SQLite initializes automatically at `.data/focusflow.sqlite`. Accounts, owned documents, tasks, preferences, reading positions, timers, completion history, events and AI caches are real persisted records. Keep this directory on a persistent disk. Restart the dev server after updating to Phase 2 so the additive migration and new tables run; existing accounts and documents are preserved. `npm run build` and `npm start` run the production build locally.

Optional configuration:

```powershell
Copy-Item .env.example .env.local
```

- Set `GOOGLE_GENERATIVE_AI_API_KEY` to your [Google AI Studio key](https://aistudio.google.com/apikey). `GOOGLE_GENERATIVE_AI_MODEL` defaults to `gemini-3.5-flash-lite`, which Google currently lists for [free-tier use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite). Restart the server after changing environment variables. Without a key, the reader works fully and AI displays an unavailable message; no fake simplification is generated.
- `DEFAULT_CONDITION=baseline` assigns the plain-reader condition to newly created participants. Existing assignments remain in SQLite.
- `ALLOW_CONDITION_SWITCH=true` exposes **Local study testing** in `/settings`. It changes the current participant's assignment, pauses a running timer and closes the previous telemetry session. Leave this disabled for assigned participants. This is a development control, not a researcher dashboard.
- `AUTH_COOKIE_SECURE=true` is needed when serving over HTTPS. The default supports local HTTP.
- `FOCUSFLOW_DB_PATH` changes the local database location. No environment file is required with the defaults.

To enable simplification and task generation, edit the ignored `.env.local` file:

```dotenv
GOOGLE_GENERATIVE_AI_API_KEY=your_ai_studio_key_here
GOOGLE_GENERATIVE_AI_MODEL=gemini-3.5-flash-lite
```

Keep the key server-side; never use a `NEXT_PUBLIC_` prefix or commit it. Use an AI Studio project on the Free tier and check its Usage and Limits page for your available quota. Quota errors are shown and are not retried automatically. Google states that free-tier content can be used to improve its products; the selected reading passage/context or assignment brief is sent to Google for generation. See [Google's pricing and data-use information](https://ai.google.dev/gemini-api/docs/pricing). Reading text, briefs, task titles, step text and AI output remain excluded from FocusFlow telemetry.

## Implemented

- Next.js 15 App Router, strict TypeScript, Tailwind semantic tokens, shadcn-style accessible Button primitive, Zustand, Zod, ESLint, Prettier, Vitest, Playwright/axe, and CI.
- Local authentication: scrypt password hashing, opaque hashed session tokens, HttpOnly cookies, same-origin mutation checks, and account-scoped queries behind a repository interface. SQLite has no RLS; ownership is enforced in application queries.
- `/dashboard`: owned document library, paste import, `.txt`/`.md`, and client-side PDF.js text extraction. Markdown is treated as plain text. Maximum 25 MB, 500 pages, one million extracted characters. Password-protected or scanned PDFs need an unlocked text layer or OCR outside the app.
- `/read/[docId]`: responsive reading workspace, CSS-variable typography controls, self-hosted Atkinson Hyperlegible Next/OpenDyslexic, light/dark/high-contrast themes, and per-user settings.
- Unicode-safe bionic segment function, toggle and intensity control. Non-Latin text passes through unchanged; content is rendered as text, never injected HTML.
- Sentence/paragraph focus using clicks, arrow keys and IntersectionObserver, plus explicit previous/next controls and saved paragraph position. Inactive text stays readable at AA contrast.
- Selected-text simplification popover and a single sparkle button beside the currently highlighted paragraph, which stays in its margin while scrolling through long passages. The button follows line focus, simplifies that exact paragraph, and supports keyboard/touch access. With line focus off, use text selection to simplify. Inline **AI-generated** card, **Show original**, cancellation, retry and a metadata-only problem report.
- Server-side Gemini through the Vercel AI SDK's Google adapter: authenticated ownership/condition checks, authoritative surrounding context, versioned prompt, bounded output, 10 requests/minute per user, 24-hour user-scoped input-hash cache. Only complete validated responses are cached; changing the model creates a separate cache entry. Provider failures are not logged with request content.
- Participant gating in `lib/condition.ts` disables typography scaffolds, bionic formatting, line focus and simplification in baseline. The API enforces the condition independently of the UI.
- `/tasks` and `/tasks/[taskId]`: brief paste/import (`.txt`, `.md`, text-based PDF), AI draft review before saving, manual plans, editable titles/steps/estimates, keyboard reordering, step removal/addition and persisted completion. Task edits use revision checks to prevent overwriting another tab's changes.
- `/api/decompose`: server-side Gemini structured generation, Zod validation of 5–10 steps with 5–25-minute estimates, 5 requests/minute per user and a 24-hour user/model/prompt-scoped cache. Incomplete/invalid output is never saved. Briefs are limited to 16,000 characters and not retained after generation; only their hash and generated plan are cached. Human edits allow 1–20 steps.
- SVG task rings in the dashboard, task library and workspace; a daily ring counts unique completed steps toward an editable 1–50-step goal (default 5). Completions use the browser's IANA time zone and reset with the local calendar day. Undo removes that day's completion; earlier days remain historical. Removing an already completed step preserves its daily history.
- One persisted work timer per account, with start, pause, resume, reset, quiet expiry and a shrinking visual bar. Remaining time derives from server timestamps, including across background tabs and reloads. Finishing a timer never completes a task automatically; completing its step stops it. Reset a timer before switching steps. Version checks prevent conflicting tab controls.
- User-controlled focus mode in both reading and task workspaces hides navigation and secondary panels. A sticky **Leave focus mode** button and Escape always exit it, with keyboard focus restored. Task completion and the work timer remain available. Route changes exit focus mode.
- Baseline retains the same editable task checklist and completion records, while disabling AI decomposition, rings/goals, timers and focus mode. Server routes enforce the relevant condition checks.
- Typed telemetry queue, batching, pagehide/visibility flush, idempotent event ingestion and server-assigned participant/session/condition metadata. Strict allowlists reject text, titles, excerpts, AI output, credentials and arbitrary error messages. Telemetry is a bounded browser-memory queue; closing an offline browser can lose unsent events.

The schema reserves `checkins` and `summaries` for later phases. Adaptive density, workload check-ins, break prompts, context recovery, researcher export, questionnaires and comprehension quizzes remain unimplemented. No external database/auth adapter or deployment has been created.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm run format:check
```

Browser tests default to installed Microsoft Edge on this Windows workstation. On another machine, install Playwright Chromium (`npx playwright install chromium`) and set `PLAYWRIGHT_CHANNEL=chromium`. CI does this automatically. Each E2E run uses a fresh database under `.data/e2e-*.sqlite`.

To test an already running QA server on port 3100 without Playwright starting another process, set `PLAYWRIGHT_EXTERNAL_SERVER=true`. That server must use an isolated database and `ALLOW_CONDITION_SWITCH=true`; never point the browser suite at your everyday profile database.

Coverage includes authentication, migrations, ownership, concurrent task/timer edits, local-day completion history, baseline UI/API gating, telemetry content rejection, Unicode segmentation, caching/rate limits/provider failures, three-theme axe scans, keyboard navigation, actual 20-page PDF extraction, task draft review, timer recovery, focus-mode exit and mobile controls. Google adapter tests use mocked HTTP streams and structured responses; a live Gemini call requires your configured key and available quota. Browser tests mock generation and do not consume your quota. Automated accessibility checks supplement, rather than replace, a manual screen-reader audit.

## Approved design and plan differences

See [docs/DESIGN_TOKENS.md](docs/DESIGN_TOKENS.md) for the extracted palette, type scale, spacing and radius decisions.

| Difference                                                                  | Reason                                                                                                         |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| SQLite and local auth replace Supabase/Postgres                             | Approved for this session; no external service required. A future deployment needs a durable database adapter. |
| Google AI Studio/Gemini replaces Claude                                     | Requested provider change; `@ai-sdk/google` replaces `@ai-sdk/anthropic` while retaining AI SDK streaming.     |
| `/settings` added                                                           | Approved route choice for shared preferences and live preview.                                                 |
| Dark/high-contrast themes and import/auth screens rebuilt                   | Stitch supplied references but no complete implementations for these states.                                   |
| Accessible darker indigo/teal, 8px controls, 16px cards                     | Resolves contradictory prose/configuration tokens.                                                             |
| Muted text replaces opacity/blur; no pulsing effects                        | Keeps text readable, focus visible, and motion quiet.                                                          |
| Two desktop task columns, stacked mobile panels; reader tools use a dialog  | Keeps the active plan readable; check-ins and adaptive density remain later phases.                            |
| Move up/down controls replace drag handles                                  | Reordering works with keyboard and touch without another dependency.                                           |
| Text/Markdown/text-based PDF briefs; no DOCX, OCR or calendar integration   | Reuses the planned importer; unsupported formats and scheduling are outside this phase.                        |
| Daily goal counts steps (default five); baseline keeps a plain checklist    | Confirmed choices for the Phase 2 study comparison.                                                            |
| No approval, verification or efficacy badges                                | The mockups' claims were unsupported.                                                                          |
| Bionic logic precedes import; condition and accessibility implemented early | Explicit session instructions override roadmap order.                                                          |
| Font files served locally; simple CSS transitions only                      | No font-CDN dependency or decorative animation library is needed.                                              |

The small `@radix-ui/react-slot`, class-variance-authority, clsx and tailwind-merge packages support the planned shadcn/ui primitive. `server-only` enforces server boundaries. No SQLite driver or additional application framework is installed. Patched dependency versions and PostCSS/parser overrides retain Next.js 15 while addressing current audit findings; the lockfile records the exact versions.

## Use the task module

1. Choose **Tasks**, paste/import a brief, and select **Break into steps**. Without an AI key, choose **Create a plan manually**.
2. Review and edit the draft, then **Save plan**. Use the up/down buttons to change step order.
3. Choose **Work on this** to start a step's timer. Pause or reset it whenever needed. Check the step off yourself when it is complete.
4. Adjust the daily step goal in **Today's momentum**. Enter focus mode when you want fewer controls; leave with the persistent button or Escape.

## Proposed Phase 3 tasks

1. Add brief, keyboard-accessible workload check-ins and persist their validated values with session ownership.
2. Implement the transparent rule-based adaptive engine in `lib/adaptive-engine.ts`; log rule inputs and density changes without content.
3. Add non-modal break suggestions with snooze and predictable scheduling.
4. Add reviewed, clearly labelled context recovery cards on returning to reading, preserving the exact position and source passage.
5. Validate user overrides, baseline gating, reduced motion and all themes for these behaviors.

Researcher export, consent workflows, quizzes and full study metrics remain Phase 4.
