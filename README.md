# FocusFlow

A neuroinclusive university reading app and controlled-study instrument. This checkout implements **Phase 0 and Phase 1 only**. The current source of truth is [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Run locally

Use **Node 24** (minimum 22.13; SQLite is built into Node). From the repository directory:

```sh
npm install
npm run dev
```

Open `http://localhost:3000`. On Windows PowerShell where script execution is restricted, use `npm.cmd` in place of `npm`. No database service, credentials, or seed command is needed. Register a local account, sign in, or choose **Continue on this device**. The device-only profile remains accessible through its cookie for 30 days; signing out of a device-only profile ends access to it.

SQLite initializes automatically at `.data/focusflow.sqlite`. Accounts, owned documents, preferences, reading positions, events and AI caches are real persisted records, not in-memory stubs. Keep this directory on a persistent disk. `npm run build` and `npm start` run the production build locally.

Optional configuration:

```powershell
Copy-Item .env.example .env.local
```

- Set `GOOGLE_GENERATIVE_AI_API_KEY` to your [Google AI Studio key](https://aistudio.google.com/apikey). `GOOGLE_GENERATIVE_AI_MODEL` defaults to `gemini-3.5-flash-lite`, which Google currently lists for [free-tier use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite). Restart the server after changing environment variables. Without a key, the reader works fully and AI displays an unavailable message; no fake simplification is generated.
- `DEFAULT_CONDITION=baseline` assigns the plain-reader condition to newly created participants. Existing assignments remain in SQLite.
- `ALLOW_CONDITION_SWITCH=true` exposes **Local study testing** in `/settings`. It changes the current participant's assignment and closes the previous telemetry session. Leave this disabled for assigned participants. This is a development control, not a researcher dashboard.
- `AUTH_COOKIE_SECURE=true` is needed when serving over HTTPS. The default supports local HTTP.
- `FOCUSFLOW_DB_PATH` changes the local database location. No environment file is required with the defaults.

To enable simplification, edit the ignored `.env.local` file:

```dotenv
GOOGLE_GENERATIVE_AI_API_KEY=your_ai_studio_key_here
GOOGLE_GENERATIVE_AI_MODEL=gemini-3.5-flash-lite
```

Keep the key server-side; never use a `NEXT_PUBLIC_` prefix or commit it. Use an AI Studio project on the Free tier and check its Usage and Limits page for your available quota. Quota errors appear in the inline card and are not retried automatically. Google states that free-tier content can be used to improve its products; the selected passage and surrounding context are sent to Google for generation. See [Google's pricing and data-use information](https://ai.google.dev/gemini-api/docs/pricing). Document text remains excluded from FocusFlow telemetry.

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
- Typed telemetry queue, batching, pagehide/visibility flush, idempotent event ingestion and server-assigned participant/session/condition metadata. Strict allowlists reject text, titles, excerpts, AI output, credentials and arbitrary error messages. Telemetry is a bounded browser-memory queue; closing an offline browser can lose unsent events.

The schema reserves `tasks`, `subtasks`, `checkins` and `summaries` for later phases. Their behaviors, adaptive density, timers, rings, break prompts, context recovery, researcher export, questionnaires and comprehension quizzes are intentionally unimplemented. No external database/auth adapter or deployment has been created.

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

Coverage includes authentication, persistence, baseline UI/API gating, telemetry content rejection, Unicode segmentation, caching/rate limits/provider failures, three-theme axe scans, keyboard navigation, actual 20-page PDF extraction and mobile controls. Google adapter tests use mocked HTTP streams and errors; a live Gemini call requires your configured key and available quota. Browser tests mock generation and do not consume your quota. Automated accessibility checks supplement, rather than replace, a manual screen-reader audit.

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
| Two desktop columns, mobile dialog                                          | Later-phase task, momentum, timer, check-in and density panels are omitted.                                    |
| No approval, verification or efficacy badges                                | The mockups' claims were unsupported.                                                                          |
| Bionic logic precedes import; condition and accessibility implemented early | Explicit session instructions override roadmap order.                                                          |
| Font files served locally; simple CSS transitions only                      | No font-CDN dependency or decorative animation library is needed.                                              |

The small `@radix-ui/react-slot`, class-variance-authority, clsx and tailwind-merge packages support the planned shadcn/ui primitive. `server-only` enforces server boundaries. No SQLite driver or additional application framework is installed. Patched dependency versions and PostCSS/parser overrides retain Next.js 15 while addressing current audit findings; the lockfile records the exact versions.

## Proposed Phase 2 tasks

1. Add owned task/subtask repository methods and `/tasks/[taskId]`, preserving baseline gating and metadata-only telemetry.
2. Implement `/api/decompose` with Gemini, versioned prompts and a Zod-validated 5–10-step plan with 5–25-minute estimates; support editing and keyboard reordering.
3. Add live SVG task/daily momentum rings driven by persisted completion events.
4. Build a timestamp-based, background-safe visual timer with pause/resume and no alarm sounds.
5. Add user-controlled focus mode with a continuously visible escape action and telemetry.
6. Integrate only the corresponding Phase 2 Stitch panels; validate baseline equivalence, keyboard access, reduced motion and all three themes.

Workload check-ins, adaptive density, breaks and AI recovery cards remain Phase 3. Researcher export, consent workflows, quizzes and full study metrics remain Phase 4.
