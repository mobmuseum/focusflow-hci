# FocusFlow

A neuroinclusive university reading and task app and controlled-study instrument. This checkout implements **Phases 0–4 and Phase 5 engineering hardening**. Manual assistive-technology/device review, the student pilot and final freeze remain pending. The current source of truth is [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Run locally

Use **Node 24** (SQLite is built into Node). From the repository directory:

```sh
npm install
npm run dev
```

Open `http://localhost:3000`. On Windows PowerShell where script execution is restricted, use `npm.cmd` in place of `npm`. No database service, credentials, or seed command is needed. Register a local account, sign in, or choose **Continue on this device**. The device-only profile remains accessible through its cookie for 30 days; signing out of a device-only profile ends access to it.

SQLite initializes automatically at `.data/focusflow.sqlite`. Accounts, owned documents, tasks, preferences, reading positions, timers, completion history, workload check-ins, consent receipts, study sessions, assessments, events and AI caches are real persisted records. Keep this directory on a persistent disk. Restart the dev server after updating to Phase 4 so new study tables initialize; existing accounts and documents are preserved. `npm run build` and `npm start` run the production build locally.

Optional configuration:

```powershell
Copy-Item .env.example .env.local
```

- Set `GOOGLE_GENERATIVE_AI_API_KEY` to your [Google AI Studio key](https://aistudio.google.com/apikey). `GOOGLE_GENERATIVE_AI_MODEL` defaults to `gemini-3.5-flash-lite`, which Google currently lists for [free-tier use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite). Restart the server after changing environment variables. Without a key, the reader works fully and AI displays an unavailable message; no fake simplification is generated.
- `DATABASE_URL` selects Supabase Postgres; leave it empty to use SQLite. See [the deployment guide](docs/DEPLOYMENT.md) for the required schema migration and Vercel environment variables.
- `DEFAULT_CONDITION=baseline` assigns the plain-reader condition to newly created participants. Existing assignments remain in the configured database.
- `ALLOW_CONDITION_SWITCH=true` exposes **Local study testing** in `/settings` for unenrolled development profiles. Enrolled participants cannot change their own condition, even when this flag is on. Researcher assignment is managed in `/study/researcher`.
- `AUTH_COOKIE_SECURE=true` is needed when serving over HTTPS outside Vercel. Vercel automatically enforces secure cookies; local HTTP works with the default.
- `FOCUSFLOW_DB_PATH` changes the local database location. No environment file is required with the defaults.

To enable simplification, task generation and optional recovery takeaways, edit the ignored `.env.local` file:

```dotenv
GOOGLE_GENERATIVE_AI_API_KEY=your_ai_studio_key_here
GOOGLE_GENERATIVE_AI_MODEL=gemini-3.5-flash-lite
```

Keep the key server-side; never use a `NEXT_PUBLIC_` prefix or commit it. Use an AI Studio project on the Free tier and check its Usage and Limits page for your available quota. Quota errors are shown and are not retried automatically. Google states that free-tier content can be used to improve its products; the selected reading passage/context or assignment brief is sent to Google for generation. See [Google's pricing and data-use information](https://ai.google.dev/gemini-api/docs/pricing). Reading text, briefs, task titles, step text and AI output remain excluded from FocusFlow telemetry.

## Implemented

- Next.js 15 App Router, strict TypeScript, Tailwind semantic tokens, shadcn-style accessible Button primitive, Zustand, Zod, ESLint, Prettier, Vitest, Playwright/axe, and CI.
- App authentication: scrypt password hashing, opaque hashed session tokens, HttpOnly cookies, same-origin mutation checks, and account-scoped queries behind asynchronous repositories. Supabase Postgres supports Vercel deployments; SQLite supports local development. Ownership is enforced in application queries; the Supabase schema also denies browser-role access with RLS and revoked privileges.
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
- Typed telemetry queue, batching, pagehide/visibility flush, idempotent event ingestion and server-verified participant/session/condition metadata. Research collection is off before consent and outside explicit study sessions. Events retain their study session at queue time; late uploads cannot move to another session. Strict allowlists reject text, titles, excerpts, AI output, credentials and arbitrary error messages. Telemetry is a bounded browser-memory queue; closing an offline browser can lose unsent events.
- Optional workload check-ins alternate mental demand/effort and frustration/fatigue, with two five-point questions and one click per answer. Saved ratings belong to the signed-in participant's session. Scheduled prompts default to 20 active minutes; manual check-in and skipping are always available. These original workload questions are inspired by workload dimensions, not a validated NASA-TLX assessment.
- Full / Reduced / Minimal layouts change chrome, reading width and AA-safe line-focus emphasis. Reduced collapses reading aids and task sidebars; Minimal also collapses main navigation. All source text remains available, saved typography is preserved, and a persistent Full control restores the layout. The task checklist and timer remain usable. Automatic layout changes require opt-in; choosing any layout manually pauses automatic rules and saves the override.
- `lib/adaptive-engine.ts` contains transparent versioned rules: a rating of 5 or two ratings of at least 4 suggests Minimal; a rating of 3–4 suggests Reduced. Two minutes of inactivity, three tab departures or six scroll reversals within five minutes can suggest Reduced. Low recent scores otherwise suggest Full. Ratings expire from rule inputs after 30 minutes. Behavior-only changes wait two minutes between applications. Rules and actual inputs/outputs are logged through typed telemetry, without content; activity is not an attention diagnosis.
- Non-modal break suggestions default to 25 active minutes, with a two-minute optional break, five-minute snooze, dismissal and a manual **Take a break** action. There is no sound, pulsing or background dimming. Starting a break atomically pauses the account's running task timer. Ending the break never resumes it automatically or completes a step.
- Welcome-back reading cards after an explicit break or at least 60 seconds away retain the paragraph and, when sentence focus is active, the exact sentence. Cards show the original passage with Resume / Review previous / Dismiss actions. Optional **AI-generated** takeaways require an explicit request; `/api/summarize` uses only a bounded 12,000-character excerpt ending at the anchor, authoritative owned document content, a versioned Gemini prompt, strict Zod output (2–3 takeaways), 5 requests/minute per user and a 24-hour user/document/position/model cache. No AI call is made just for leaving or returning.
- All Phase 3 preferences are persisted per user in `/settings`. Baseline has no workload prompts, density changes, break reminders, context cards or summary access. UI gates and authenticated same-origin APIs enforce this independently.
- `/study`: editable versioned course-study consent, adult/sharing/agreement confirmations, optional participation, researcher assignment, owned reading/task selection, explicit session start/finish, six-item Raw TLX, reviewed reading quizzes and withdrawal. Each participant uses one assigned version. Baseline receives the same measurement forms.
- `/study/researcher`: local role-protected configuration, pseudonymous participant list, fixed condition assignment, selected-excerpt quiz review/edit/approval, session summaries and CSV exports. Researcher roles are granted with `node scripts/researcher.mjs grant registered-email@example.edu`; no user-facing endpoint can grant roles.
- Comprehension quizzes use only an explicitly submitted reading excerpt (first up to 20,000 characters). A researcher can write questions manually or generate a Gemini draft, then review five questions, four options each and an exact supporting quote. Zod validates all output, ownership/consent are rechecked after generation, calls are limited to five/minute per researcher and participant, and incomplete drafts never publish. Approved quizzes are frozen; answer keys are never sent to participants, and assessments accept one submission.
- Session, raw-event and quiz-response CSVs exclude names, emails, document/task text, question wording and AI text. Exports include workload subscales/Raw TLX, completion denominators/rates, observed focus intervals, event counts and quality indicators. Spreadsheet formulas are escaped. Legacy development telemetry is excluded; withdrawn/expired study records cannot be exported.
- Course-study consent defaults to a **closed draft**, proposing 90-day retention and deletion on withdrawal. Researchers must review wording/contact/policy before opening enrollment. Withdrawal deletes app-held study records and shared excerpts while preserving personal app data; cleanup also runs on study status/export access. `node scripts/cleanup-study.mjs` supports scheduled cleanup while the app is unused. Downloaded exports require researcher-managed retention/deletion.

Pacing clocks, recent activity counters, active breaks, manual check-in drafts and recovery anchors are session UI state; reloading restarts pacing and clears a pending card/break. Study sessions, saved preferences, workload ratings, cached AI summaries and task timers survive reloads. Manual layout choices take effect immediately even if saving fails; an error identifies a session-only override. Quiet reading without interaction counts for up to two minutes before pacing pauses. Recovery uses the focused unit or nearest visible paragraph; it does not infer which words were actually read. A server-only Supabase Postgres adapter and Vercel configuration are included; actual hosted setup requires your Supabase/Vercel accounts. A real screen-reader/device audit and the student pilot remain pending.

Phase 5 adds native off-screen rendering for large documents, deferred bionic formatting (including chunks of very long paragraphs), nearby sentence observation and faster memory-bounded word segmentation. Full source text remains searchable, selectable and available to assistive technology in both conditions. Keyboard hardening covers skip links, mobile dialog Tab/Escape, retained reading position when changing granularity, study assessment focus and workload descriptions, forced colors, reduced motion, narrow layouts and dynamically measured sticky-header offsets. Background study polling failures no longer interrupt personal reading. No dependencies were added.

## Checks

For hosted setup, follow [Deploy to Vercel with Supabase](docs/DEPLOYMENT.md). Run the SQL migration, configure Vercel's server-only environment variables, then deploy. Existing local SQLite data is not copied automatically.

```sh
npm run lint
npm run typecheck
npm test
npm run test:postgres
npm run test:e2e
npm run build
npm run format:check
```

Browser tests default to installed Microsoft Edge on this Windows workstation. On another machine, install Playwright Chromium (`npx playwright install chromium`) and set `PLAYWRIGHT_CHANNEL=chromium`. CI does this automatically. Each E2E run uses a fresh database under `.data/e2e-*.sqlite`.

To test an already running QA server on port 3100 without Playwright starting another process, set `PLAYWRIGHT_EXTERNAL_SERVER=true` and `PLAYWRIGHT_TEST_DB` to that server's isolated SQLite path. The latter lets study tests exercise the real local researcher-role command against the same test database. The server must use `ALLOW_CONDITION_SWITCH=true`; never point the browser suite at your everyday profile database.

Coverage includes authentication, additive migrations, ownership, concurrent task/timer edits, local-day completion history, baseline UI/API gating, telemetry content rejection, Unicode segmentation, caching/rate limits/provider failures, three-theme axe scans, keyboard navigation, actual 20-page PDF extraction, task draft review, timer recovery, focus-mode exit, workload-driven density with manual override, break/timer integration, exact sentence recovery, bounded summary inputs, consent/session boundaries, researcher roles, reviewed-quiz grading, CSV privacy, withdrawal/expiry and mobile controls. Google adapter tests use mocked HTTP streams and structured responses; a live Gemini call requires your configured key and available quota. Browser study flows review manual questions and do not consume your quota. Automated accessibility checks supplement, rather than replace, a manual screen-reader audit.

## Approved design and plan differences

See [docs/DESIGN_TOKENS.md](docs/DESIGN_TOKENS.md) for the extracted palette, type scale, spacing and radius decisions.

| Difference                                                                  | Reason                                                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Supabase Postgres for hosting; SQLite for local development                 | Requested deployment update. Existing FocusFlow authentication and ownership checks are preserved.           |
| Google AI Studio/Gemini replaces Claude                                     | Requested provider change; `@ai-sdk/google` replaces `@ai-sdk/anthropic` while retaining AI SDK streaming.   |
| `/settings` added                                                           | Approved route choice for shared preferences and live preview.                                               |
| Dark/high-contrast themes and import/auth screens rebuilt                   | Stitch supplied references but no complete implementations for these states.                                 |
| Accessible darker indigo/teal, 8px controls, 16px cards                     | Resolves contradictory prose/configuration tokens.                                                           |
| Muted text replaces opacity/blur; no pulsing effects                        | Keeps text readable, focus visible, and motion quiet.                                                        |
| Two desktop task columns, stacked mobile panels; reader tools use a dialog  | Full layout matches the existing workspace; quieter layouts expose collapsed reading aids on demand.         |
| Automatic density is opt-in, with persisted manual overrides                | Keeps adaptations explainable and under the student's control.                                               |
| Breaks and recovery cards use non-modal, accessible panels                  | Avoids the designs' dimmed/blurred background and focus interruption; no unsupported efficacy claims.        |
| Recovery AI is requested explicitly; excerpts are bounded                   | Controls API usage and content sharing; the original anchor is immediately available without AI.             |
| Move up/down controls replace drag handles                                  | Reordering works with keyboard and touch without another dependency.                                         |
| Text/Markdown/text-based PDF briefs; no DOCX, OCR or calendar integration   | Reuses the planned importer; unsupported formats and scheduling are outside this phase.                      |
| Daily goal counts steps (default five); baseline keeps a plain checklist    | Confirmed choices for the Phase 2 study comparison.                                                          |
| No approval, verification or efficacy badges                                | The mockups' claims were unsupported.                                                                        |
| Bionic logic precedes import; condition and accessibility implemented early | Explicit session instructions override roadmap order.                                                        |
| Font files served locally; simple CSS transitions only                      | No font-CDN dependency or decorative animation library is needed.                                            |
| Native rendering virtualization retains the complete source DOM             | Preserves browser find, copy and assistive-technology reading while deferring off-screen layout/bionic work. |

The small `@radix-ui/react-slot`, class-variance-authority, clsx and tailwind-merge packages support the planned shadcn/ui primitive. `server-only` enforces server boundaries. No SQLite driver or additional application framework is installed. Patched dependency versions and PostCSS/parser overrides retain Next.js 15 while addressing current audit findings; the lockfile records the exact versions.

## Use the task module

1. Choose **Tasks**, paste/import a brief, and select **Break into steps**. Without an AI key, choose **Create a plan manually**.
2. Review and edit the draft, then **Save plan**. Use the up/down buttons to change step order.
3. Choose **Work on this** to start a step's timer. Pause or reset it whenever needed. Check the step off yourself when it is complete.
4. Adjust the daily step goal in **Today's momentum**. Enter focus mode when you want fewer controls; leave with the persistent button or Escape.

## Use adaptive support

1. Open a document or a saved task. Pick Full, Reduced or Minimal in the layout controls. **Why this layout?** explains suggestions and offers an explicit automatic-mode switch.
2. Choose **Check in now** and answer two quick ratings, or skip. With automatic changes enabled, high ratings immediately reduce the layout. Picking Full yourself pauses automatic changes.
3. Configure prompts and intervals in **Preferences → Check-ins & gentle pacing**. Scheduled prompts count visible workspace time with recent interaction, excluding breaks and time away.
4. Choose **Take a break**, or wait for a reminder. Snooze or keep going whenever preferred. After returning to reading, open the welcome-back card, optionally request takeaways, then resume at the saved unit.

## Run the course study

See [docs/STUDY_PROTOCOL.md](docs/STUDY_PROTOCOL.md) for researcher setup, participant steps, exact metric definitions, retention commands, sources and study limitations. The study uses one assigned condition per participant and participants' own uploads. Assignment is manual; different readings/quizzes/tasks mean condition averages alone cannot establish causation.

## Combined Phase 4–5 review and remaining pilot

Follow [docs/PHASE_4_5_REVIEW.md](docs/PHASE_4_5_REVIEW.md) for the complete review, performance reproduction and pilot checklist. The engineering checks include large-document text/search/selection, all-theme axe scans, keyboard and study flows, plus a production reader-ready budget below two seconds on the documented local benchmark. Raw measurements are in [docs/performance/reader-2026-10-25.json](docs/performance/reader-2026-10-25.json).

Remaining work requires real reviewers/participants: assistive-technology and intended-device checks, a 3–5-student pilot, resolution of findings, then protocol/build freeze. Enrollment/contact wording still needs researcher review before recruitment.
