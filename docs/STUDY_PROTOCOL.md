# FocusFlow course-study protocol

Phase 4 uses a **between-participant comparison**: each participant receives one researcher-assigned version. Participants choose their own uploads and tasks. Neither the app nor this draft claims ethics approval or clinical efficacy.

## Researcher setup

Researchers can create participant sign-in accounts in **Bulk import users** at `/study/researcher`. Download the CSV template, add `name,email,password` columns, or use the same headings in the first worksheet of an `.xlsx` file. Use text password cells with 10–128 characters, up to 100 users and 1 MB per file. Preview the names/emails, fix any row errors, then choose **Create users**. All rows must be valid and have unique, unused emails; existing accounts are never updated. Share credentials privately with each person. Account creation does not enroll participants, record consent, assign a study condition or grant researcher access; the participation flow below still applies. Credentials are not included in telemetry or research exports. Older `.xls` files must first be saved as `.xlsx`.

1. Restart the app after updating. New study tables are additive; existing personal data stays intact.
2. Register an ordinary account for the researcher. Grant that account access from the repository terminal:

   ```powershell
   node scripts/researcher.mjs grant your-course-email@example.edu
   ```

   Use the account's actual registered email. `revoke` removes access. These commands use `DATABASE_URL` from `.env.local` when set, otherwise the local `FOCUSFLOW_DB_PATH`. Point them at the same database as the app. See [deployment setup](DEPLOYMENT.md) for hosted accounts. No website endpoint can grant a role.

3. Refresh the app and open **Researcher** at `/study/researcher`.
4. Review the generated course-study consent draft, replace the generic contact with your course team's contact, and confirm the retention and withdrawal policy. The initial proposal is 90 days with deletion on withdrawal. Keep the prose consistent with the configured policy.
5. Check the review confirmation, open enrollment and save. Publishing creates a consent version. Existing participants must consent to revised information before starting another session. Active sessions must finish before protocol changes.

The draft is editable course-project wording, not a claim of institutional approval. It explains voluntary participation, no grade consequences, pseudonymous IDs, activity limitations, reading excerpt sharing, AI processing, retention and withdrawal. Joining requires an explicit adult confirmation (18+), agreement and understanding of selected-reading sharing. Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) describe unpaid-service processing and age requirements.

## Participant workflow

1. Register/sign in or use a device-only profile, then open **Study**. Ordinary reading and tasks remain available without enrollment; their interactions are not saved as research telemetry.
2. Review the study information and explicitly agree. Give the researcher the displayed participant ID. A device-only profile is accessible through its cookie, so keep that device/cookie until the session and withdrawal window are finished.
3. The researcher assigns Baseline or FocusFlow. Assignment is fixed for this enrollment and the local self-switch is disabled. Assignment is manual; the software does not randomize or balance the groups.
4. Choose an owned reading and/or task. For a reading, explicitly submit its beginning (up to 20,000 characters) for a comprehension quiz. The researcher can access that excerpt only; their dashboard cannot browse the participant's library. Remove sensitive/private material before submitting. The five-question assessment covers this submitted excerpt, not the remainder of a long document.
5. The researcher writes or asks Gemini to draft five questions, checks every option and its exact source quote, then approves the quiz. Source-quote validation checks that the quote occurs in the excerpt; it cannot prove question quality. Approved quizzes are frozen. Participant APIs do not expose the key or explanations.
6. Choose **Start study session**. Open the selected reader/task, work at your own pace, then choose **Finish study session**. Finishing pauses a running task timer and ends the work measurement interval.
   The assigned version applies only to that selected reading/task while the work interval is active. Other personal documents/tasks use FocusFlow. Before starting and immediately after finishing (including while answering the post-session forms), personal use defaults to FocusFlow with the participant's saved preferences. The recorded study condition stays frozen; personal feature use and check-ins are excluded from study measurements.
7. Answer six post-session workload ratings and the reviewed quiz. The quiz may be skipped; skipped and missing outcomes stay distinct from zero scores. The server accepts only one answer submission. Baseline receives the same measurement forms without reading, planning or adaptation aids.
8. Withdraw from the Study page whenever desired. Under the draft's deletion policy, study sessions/events, assessment answers and shared quiz excerpts are deleted from the app, while personal documents/tasks/preferences remain. A minimal withdrawn marker prevents accidental collection. Previously downloaded exports must be deleted separately by the researcher.
9. To participate again using the same account, choose **Rejoin study**, review the current information, and select all three consent confirmations before **Agree and rejoin study**. Enrollment must be open. Canceling leaves the withdrawal in place. Rejoining keeps the participant ID and withdrawal history, starts a fresh consent/retention period, and requires a new researcher condition assignment. Request a new reviewed quiz for reading sessions. Deleted records stay deleted; any retained withdrawn sessions remain excluded from exports and incoming events and expire on their original schedule. Coordinate repeat participation with the researcher and record it in the analysis rather than treating the returning participant as a new person.

## Measures and export definitions

- **Condition:** server-recorded assignment, frozen at session start. Changing a request payload cannot change it.
- **Active time:** union of observed intervals while the selected reading/task route is visible, the window is focused, interaction occurred within two minutes, and no explicit break is active. A five-second observation includes only an enum, boolean and random tab ID; no keystrokes, scroll coordinates or text are collected.
- **Focus duration:** continuous active intervals before an observed off-task transition. Exports include longest and mean bout duration and bout count. Overlapping tabs are merged, so they do not double-count time. Gaps between observations contribute at most 15 seconds; an unpaired final observation contributes at most five seconds. Empty observations and capped gaps are visible data-quality indicators. These are operational interaction measures, not evidence of attention or comprehension.
- **Task completion:** initially unfinished steps completed at session end divided by the initially unfinished count. Already completed steps and later-added steps are excluded. Removing a selected step cannot increase the rate; the removed count is exported. A zero denominator is missing/not applicable, not 0% or 100%. Active sessions have no final completion rate.
- **Raw TLX:** six ratings from 0 to 100 in increments of five, with no preselected answer, then their unweighted mean. Performance runs from perfect success (0) to failure (100), so larger values have the same burden direction as the other items. All six ratings remain available in the export. This is the unweighted variant, not the original weighted score, and is distinct from Phase 3 check-ins. See [NASA's instrument information](https://www.nasa.gov/human-systems-integration-division/nasa-task-load-index-tlx/) and [NASA's discussion of Raw TLX](https://hsi.arc.nasa.gov/flightcognition/Publications/NASA_TM_2013_216557.pdf).
- **Comprehension:** correct answers out of five for the frozen, researcher-reviewed quiz. Answer indices are zero-based. Quiz IDs link responses to review records; question text, source quotations and answer keys are not included in CSVs.

Researchers can download session metrics, allowlisted raw events and quiz response indices. Each CSV contains participant/session IDs and condition; none contains account names, emails, uploaded text, task wording, AI text or question wording. CSV fields are quoted and guarded against spreadsheet formulas. Legacy development events are excluded. Exports require a server-verified researcher role and are audited.

In **Sessions & measurements**, use a row's trash icon and confirm **Delete session** to permanently remove that session and its events, check-ins, workload ratings and quiz responses. Cancel leaves the records intact. Deleting an active session stops its measurement interval and pauses its running timer. The account's documents, tasks, enrollment, quiz templates and other sessions remain available. Deletions require researcher access and leave a metadata-only audit record. Already downloaded CSVs must be updated or removed separately.

Because participants use different content/tasks and assignment is manual, condition averages alone do not establish causation. Record your assignment procedure and comparable task requirements in the course report. Review quiz quality and passage difficulty; do not describe different participant-generated quizzes as a standardized comprehension test.

## Retention and operational limits

Study status/export access runs expiry cleanup. Vercel deployments also have a daily authenticated cleanup cron; set `CRON_SECRET` as described in [deployment setup](DEPLOYMENT.md). For other hosts, schedule this command while the database is available:

```powershell
node scripts/cleanup-study.mjs
```

Use Node 24 as required by the project.

Cleanup removes expired study records and shared quiz excerpts without deleting the personal library. The app cannot run cleanup while switched off and cannot recall CSVs already downloaded. Researchers are responsible for secure export storage and timely deletion.

Browser telemetry is memory-backed and bounded; offline closure may lose unsent events. Explicit session IDs travel with queued events so late batches cannot be attached to another session. The server rejects unconsented, withdrawn, expired, foreign or incorrectly conditioned uploads. Workload forms, session snapshots and quiz responses are persisted directly in the configured database (Supabase Postgres for hosting, SQLite locally) and do not depend on the telemetry queue succeeding.

Phase 5 engineering hardening adds native off-screen rendering, deferred bionic formatting, keyboard/focus fixes and production benchmarks. Follow [PHASE_4_5_REVIEW.md](PHASE_4_5_REVIEW.md) for combined verification, a real screen-reader/device review and the pending 3–5-student pilot. Resolve findings before freezing protocol and implementation versions.
