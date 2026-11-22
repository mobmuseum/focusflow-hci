# FocusFlow – Implementation Plan (Next.js)

## Accepted implementation decisions (24 October 2026)

- Researcher bulk account creation (22 November 2026): server-verified researchers can preview and create up to 100 users from CSV or Excel (.xlsx, first worksheet), with a 1 MB file limit and name/email/password columns. Parse locally, validate again on the server, reject duplicate or existing emails and create the complete batch atomically using salted password hashes. Imported accounts receive no researcher role, consent, enrollment or assigned study condition; retain the normal consent and assignment workflow in both conditions. Telemetry contains only action, format and count; the researcher audit records only the action. No schema migration is required.

- Researcher-prepared readings and direct quiz approval (4 November 2026): researchers upload/paste common readings (100–20,000 characters; TXT, Markdown and text-based PDF), write/import/load questions or explicitly request a Gemini draft, and approve a fixed reading/quiz pair without participant enrollment or a pending request. Keep uploaded/imported common reading text in the researcher library; saving a participant-derived quiz continues to retain only questions, evidence and a fingerprint until a researcher attaches a matching common reading. Existing library entries remain unapproved and never become visible automatically. Questions lock permanently on first reuse or approval; prior library versions also remain locked, so a CSV library ID always identifies the same question set, including after participant withdrawal. Consented participants in either condition can select approved prepared readings; create owned reading/quiz snapshots with their consent expiry and original researcher approval. Matching new personal-upload requests can also receive the centrally approved quiz. Participant APIs never expose keys/evidence; deletion preserves copied materials, measurements and provenance. SQLite upgrades to version 6; hosted Postgres needs `supabase/migrations/20261104010000_shared_study_readings.sql`. This supersedes the previous per-participant approval requirement for centrally approved materials.

- Shared quiz library (4 November 2026): researchers can save approved quizzes or import researcher-authored JSON materials, then load a fixed copy into another participant's request without Gemini. Require a complete passage match (ignoring whitespace), reanchor evidence and retain per-participant review/approval. Imported/saved materials require explicit permission to reuse and no private participant information. The library stores questions, evidence and a source fingerprint, without participant links or complete excerpts; it survives participant withdrawal/expiry. Library deletion preserves approved copies, scores and provenance. Editing a copied question clears its library provenance; CSVs include `quiz_library_id` without wording or keys. SQLite upgrades to version 5 automatically; apply `supabase/migrations/20261104000000_quiz_library.sql` to hosted Postgres before deploying. The fixed rainwater reading and quiz are in `research-materials/rainwater/`.

- Preference save recovery (4 November 2026): settings loaded from the database are already saved. Persist only actual edits, debounce and serialize writes, bound stalled requests, and clear errors after a successful retry or when the selected preferences match the acknowledged saved value. Reconcile edits reversed during an in-flight save so the database and current controls agree. Keep study condition checks intact. The withdrawal card uses Rejoin study; personal documents remain accessible from the main navigation.

- Personal versus study workspace (4 November 2026): researcher assignment applies only to the reading/task selected for an active consented study session, from Start through Finish. All other personal documents/tasks, and all personal use before or after the work interval, use FocusFlow. Assessment, withdrawal, expiry, abandonment and researcher deletion end study feature restrictions without changing the frozen session assignment. Preserve personal preferences. Resolve the same resource scope on the server for AI/timer/adaptive access; personal activity/check-ins must not enter study measurements. Keep the explicit local testing override for unenrolled development profiles. No schema migration is required for this scope change.

- Researcher session deletion (3 November 2026): each Sessions & measurements row has a trash action with an inline confirmation. A server-verified researcher can permanently delete a single study session, its events, check-ins, workload ratings and quiz responses. Pause the participant's running timer when deleting an active session, reject delayed events for the deleted session, and record a metadata-only audit entry. Keep personal documents/tasks, enrollment, quiz templates and other sessions intact. No additional schema migration is needed.

- Study rejoining (3 November 2026): withdrawn participants can choose Rejoin study on the same account while enrollment is open. Fresh explicit consent to the current information renews the consent period and clears the assignment for researcher review. Keep a minimal withdrawal history, never restore deleted outcomes or quizzes, and permanently exclude withdrawn sessions from exports and event ingestion. Previously retained sessions keep their original expiry, including across later enrollment or withdrawal. SQLite upgrades automatically; hosted databases require `supabase/migrations/20261103000000_study_rejoin.sql` before deploying this version.

- Deployment update (2 November 2026): use Vercel for hosting and Supabase Postgres for durable hosted storage, as requested by the user. `DATABASE_URL` selects the server-only asynchronous Postgres adapter; local development and browser tests retain SQLite. Keep the existing FocusFlow account/session system and application ownership checks. Supabase Auth is not part of this change. The Postgres migration enables RLS and revokes browser-role access; the server uses the private database connection. On Vercel, missing database configuration fails closed instead of writing ephemeral SQLite. See `docs/DEPLOYMENT.md` for setup and verification.

- Phases 0–4 and Phase 5 engineering hardening are implemented. A real assistive-technology/target-device review, the 3–5-student pilot and final freeze remain pending. Use `docs/PHASE_4_5_REVIEW.md` for the combined review. Validate and commit each implementation step.
- Use SQLite for local development, with Node's built-in `node:sqlite` and a repository interface. Local development requires no external database; hosted deployments use the Supabase adapter described above. All queries must enforce user ownership; SQLite has no row-level security.
- Local accounts use salted scrypt password hashes and opaque, hashed, expiring session tokens in HttpOnly cookies. Device-only accounts are also available.
- Participant conditions, privacy-safe telemetry, and accessibility are foundational, even though later phases below describe their broader study workflows.
- Add `/settings` for reading preferences. Baseline disables all reading scaffolds through `lib/condition.ts`, including server-side AI access.
- Stitch exports are in `frontend/stitch_focusflow_adhd_study_app/stitch_focusflow_adhd_study_app/`. Use warm cream, accessible indigo `#3250D3`, dark teal, 8px controls and 16px cards; dark and high-contrast themes get semantic equivalents. Do not blur text or reduce its contrast below AA. Do not add decorative pulsing.
- Self-host Atkinson Hyperlegible Next and OpenDyslexic with their licenses. Omit unsupported approval, verification, and efficacy claims from the mockups.
- Local SQLite needs a persistent writable filesystem. Vercel deployments use Supabase Postgres with a transaction pooler, verified TLS and unnamed parameterized queries through `pg`. Async transactions preserve task/timer revisions and study boundaries across instances. A daily authenticated Vercel cron runs study-retention cleanup.
- Deployment hardening (2 November 2026): a live read-only probe reproduced concurrent queries hanging with Postgres.js on the shared transaction pooler. Replace it with `pg`, reserve one client for each transaction, release failed sockets, bound pool/query/lock waits and attach Vercel pool lifecycle management. Pin functions to Dublin (`dub1`) beside the current `eu-west-1` database. Reuse identity reads within an SSR request and avoid a write transaction for retention checks with no expired records. Sign-in has a 30-second client timeout with an accessible retry error. `db:check` verifies concurrent replies and a transaction, in addition to schema/TLS.
- Follow-up provider decision: use Google AI Studio's Gemini API through `@ai-sdk/google` and the existing Vercel AI SDK, replacing Claude. Default to the free-tier-eligible `gemini-3.5-flash-lite`; configure the model and server-only key in `.env.local`. Keep streaming, user-scoped caching, rate limits, condition checks, and telemetry privacy unchanged.
- Phase 2 study decisions: baseline retains a plain editable task checklist but disables AI decomposition, rings, timers and focus mode. The daily ring measures unique completed steps toward a persisted user goal (default five), using the browser's local time zone.
- Task drafts require review before saving; generated plans have 5–10 steps with 5–25-minute estimates. Manual edits allow 1–20 steps. Reuse `.txt`, `.md` and text-based PDF import, with a 16,000-character brief limit; DOCX/OCR and calendar scheduling remain outside this phase. Use explicit keyboard/touch reorder buttons in place of drag handles.
- Task timers persist server timestamps and revisions in SQLite, with one timer per account. Completing a step stops its timer; time expiry never completes a step. Condition changes pause running timers. Focus mode is a user-controlled session flag, with a continuously visible escape action and no automatic adaptation yet.
- Phase 3 density is manual by default, with explicit opt-in to automatic rules and a persistent manual override. Full / Reduced / Minimal change chrome, reading width and the existing AA-safe focus emphasis; they never hide document text or change saved typography. Activity signals are counts, not an attention diagnosis. New check-ins apply immediately in automatic mode; behavior-only adaptations have a two-minute cooldown.
- Phase 3 check-ins alternate two original five-point questions (mental demand/effort, then frustration/fatigue), default every 20 active minutes. These are lightweight workload items, not the validated full NASA-TLX instrument. Break reminders default to 25 active minutes, with a two-minute optional break, five-minute snooze and dismissal. Preferences and check-ins are owned SQLite records; pacing clocks are session UI state.
- Recovery cards use the actual reading anchor after an explicit break or at least 60 seconds away. Gemini takeaways are requested explicitly, use only bounded prior content from the owned document, and are labelled AI-generated. Baseline disables every Phase 3 aid at both UI and API boundaries.
- Phase 4 study decisions (25 October 2026): one researcher-assigned condition per participant, participants' own uploads, and the unweighted six-rating Raw TLX form after explicitly finished study sessions. Measurement and reviewed comprehension quizzes are available in both conditions.
- The user authorized drafting course-study consent and privacy information. The editable draft proposes 90-day retention and deletion of app-held study records on withdrawal, and explains Google processing and researcher review of a selected upload excerpt. Enrollment starts closed and requires researcher review/publication; no approval or diagnosis claims are made.
- Researcher roles are granted/revoked through a local command, never participant-controlled APIs. Only explicit consented study sessions enter research exports; legacy development events are excluded. Research CSVs use pseudonymous participant IDs and exclude account identity and document/task text.
- Phase 5 uses native rendering virtualization (`content-visibility: auto`) and deferred bionic enhancement, retaining complete text for find, selection and assistive technology in both conditions. The local production reader-ready benchmark meets the two-second budget; this is not an intended-device guarantee. A real screen-reader/zoom/device review, 3–5-student pilot and final freeze remain explicit review gates.

The original roadmap follows; these accepted decisions override conflicting details.

Built from the Feature Set PDF, the presentation and the four reference papers.

## 1. Recommended stack

- **Framework:** Next.js 15 (App Router) + TypeScript
- **UI:** Tailwind CSS + shadcn/ui (accessible primitives), CSS variables for all typography and theme controls
- **Client state:** Zustand (focus session, UI density level, reader settings)
- **Database/Auth:** Supabase Postgres for hosting, SQLite for local development, asynchronous typed repositories, FocusFlow account authentication, and explicit user ownership checks on every data access. See the accepted decisions above.
- **AI:** Google AI Studio's Gemini API via the Vercel AI SDK. Streaming for text simplification; structured JSON output (validated with Zod) for the task decomposer and summary cards.
- **Documents:** pdf.js (client-side PDF text extraction), plus paste-text and .txt/.md import
- **Visuals:** hand-written SVG for rings and timer, Framer Motion for gentle transitions (respect prefers-reduced-motion)
- **Testing:** Vitest (pure logic), Playwright (flows), axe-core (accessibility)
- **Hosting:** Vercel

## 2. Architecture

```
/app
  (marketing)/page.tsx
  (app)/dashboard/       -> documents + tasks overview
  (app)/read/[docId]/    -> Reading module
  (app)/tasks/[taskId]/  -> Task module
  (app)/study/           -> researcher view: conditions, export
  api/simplify/          -> streaming LLM route
  api/decompose/         -> structured LLM route
  api/summarize/         -> context preservation cards
  api/telemetry/         -> batched event ingest
/lib
  bionic.ts              -> pure function: text -> segments (unit tested)
  adaptive-engine.ts     -> rule-based density state machine
  telemetry.ts           -> event queue, batching, flush on pagehide
  prompts/               -> versioned prompt templates
/components  reader, rings, timer, checkin, break-prompt, summary-card
/stores      session.ts, settings.ts
```

**Core data model:** `users`, `participants` (anonymous ID + condition), `documents`, `tasks`, `subtasks`, `sessions`, `checkins` (mental demand, effort, frustration, fatigue), `events` (type, payload JSON, timestamp), `summaries`.

## 3. Phased roadmap

### Phase 0 – Foundations (about 1 week)

- Repo, CI, linting, Tailwind/shadcn, design tokens from the Stitch design
- Auth, database schema, settings persistence
- Telemetry skeleton, so every later feature emits events from day one
- **Done when:** a user can sign in and import a document

### Phase 1 – Adaptive Reading & Focus Module (about 2 weeks)

1. **Import and parse** (PDF/paste/text) into paragraphs and sentences (Intl.Segmenter)
2. **Typography controls:** sliders write CSS variables (line-height, letter-spacing, font size); font toggle including OpenDyslexic (self-hosted); high-contrast themes; persisted per user
3. **Bionic Reading Engine:** pure function bolding the first \~40–50% of each word, with a toggle and an intensity slider
4. **Line-Focus Isolation Mask:** an active-sentence index, advanced by click, arrow keys or scroll position (IntersectionObserver); non-active blocks drop to low opacity. Provide a "Sentence / Paragraph" granularity switch.
5. **Contextual Simplification:** text selection shows a small popover; call `/api/simplify` with the selection plus surrounding context; stream the result into an inline side card (no navigation away). Show a single keyboard/touch-accessible sparkle button only in the currently highlighted paragraph's margin, sticky within long paragraphs, to simplify that exact paragraph without returning to the top. In sentence focus, show it beside the containing paragraph. When line focus is off, retain selected-text simplification.

- **Done when:** a 20-page PDF can be read end to end with all four controls and no layout jank

### Phase 2 – Executive Function & Task Module (about 2 weeks)

1. **AI Micro-Task Decomposer:** paste an assignment brief or upload a file; the API returns `{title, steps:[{text, estMinutes}]}` (Zod-validated, capped at roughly 5–10 steps with 5–25 min each); steps are editable (human-in-the-loop, per Paper 03)
2. **Visual Momentum Rings:** SVG ring per task plus a daily ring; animated fill and a subtle completion cue on each step
3. **Time-Blindness Timer:** a shrinking visual (disc or bar) driven by timestamps, not setInterval counting, so it stays accurate in background tabs; colour shifts gently and no alarm sounds
4. **State-Aware Friction Controls:** a `focusMode` flag that collapses navigation and non-essential UI. Always keep a visible "Leave focus mode" escape hatch, and log each use.

- **Done when:** an assignment can be decomposed, worked through with the timer, and the rings update live

### Phase 3 – Adaptive AI & Personalization (about 2 weeks)

1. **Workload check-ins:** a 1-click, 5-point prompt every N minutes (default 20). Use 1–2 NASA-TLX-derived items per prompt (mental demand, frustration, effort) so it stays light.
2. **Adaptive engine (v1 is rule-based, not ML):** inputs are check-in scores, idle time, tab-blur count and scroll reversals; output is a density level (Full / Reduced / Minimal) that scales visible chrome, text block size and mask strictness. The rules are transparent and logged.
3. **Micro-Break Scheduler:** after a sustained focus interval, show a non-modal prompt (stretch/breathing); snooze allowed
4. **Context Preservation Cards:** on return from a break or tab blur over a threshold, show the exact position, last read passage and 2–3 AI takeaways, generated from content read so far

- **Done when:** changing check-in scores visibly changes density, and returning from a break shows a correct card

### Phase 4 – Evaluation instrumentation (about 1 week, overlapping)

- **Condition switch:** `FocusFlow` vs `Baseline` (plain reader without scaffolds), assigned per participant, supporting the controlled trial in the presentation
- **Metrics from events:** task completion rate, focus duration (continuous active time before an off-task event), post-session NASA-TLX form (all six subscales)
- **Add reading comprehension:** the presentation lists it as a primary metric but the Feature Set PDF does not. Add a short post-reading quiz (generated, then researcher-reviewed) so the two documents agree.
- **Researcher export:** CSV of per-session metrics and raw events
- **Consent and privacy:** consent screen, anonymous participant IDs, no document text stored in telemetry

### Phase 5 – Hardening and pilot (about 1–2 weeks)

- WCAG 2.2 AA audit, full keyboard navigation, screen-reader pass, reduced-motion support
- Performance budget: first render of reader under 2 s; large documents virtualised
- Pilot with 3–5 students, then fix and freeze for the main study

## 4. Key risks and decisions

- **Bionic Reading evidence is mixed.** Treat it as a toggle and an experimental variable rather than a guaranteed benefit. This fits your study design.
- **LLM latency and cost.** Stream outputs, cache by hash of input, set per-user rate limits, keep API keys server-side only.
- **Hallucinated simplifications.** Label AI output clearly, show the original on hover, and offer a "report a problem" button. Your comprehension metric will catch quality issues.
- **Friction controls can frustrate users.** Keep the escape hatch and let users tune strictness.
- **Ethics and data.** Check whether your institution needs ethics/IRB approval before recruiting ADHD participants. Treat session data as health-adjacent: minimise it and be explicit about retention.
- **Uploaded documents may be copyrighted.** Process them for the user only and do not share or train on them.
- **Scope.** If time is short, cut order is: friction controls, then break scheduler, then context cards. Do not cut telemetry.

## 5. Suggested first-week checklist

1. Generate the frontend in Stitch (prompt provided) and agree the design tokens
2. `npx create-next-app@latest focusflow --ts --tailwind --app`
3. Add shadcn/ui, Zustand, Zod, Supabase client, Vitest
4. Implement `lib/bionic.ts` with tests, as the first real feature
5. Build the reader page with typography controls
6. Wire `/api/simplify` end to end with streaming
