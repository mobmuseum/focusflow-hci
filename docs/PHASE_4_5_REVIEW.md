# Combined Phase 4–5 review and pilot

Phase 5 engineering hardening is implemented. A real assistive-technology review, intended-device performance tests and the 3–5-student pilot remain pending. This is not a completed WCAG conformance audit or student pilot.

## Run and prepare

Use Node 24 LTS. Restart the app with `npm.cmd run dev` after updating; no new dependencies or environment variables are required. Keep `.env.local` private. SQLite accounts and personal data remain in `.data/`.

Use separate accounts/browser profiles for the researcher and each assigned condition. Grant the registered researcher account with `node scripts/researcher.mjs grant your-registered-email@example.edu`. In `/study/researcher`, review the draft participant information, enter actual researcher contact details and policy, and open enrollment. The draft still starts closed. See [STUDY_PROTOCOL.md](STUDY_PROTOCOL.md) for setup and exact metric definitions.

## Combined walkthrough

| Check               | Expected result                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Personal use        | Import/read, use tasks/preferences before consent; no research telemetry is collected.                                                                                                                                       |
| Enrollment          | Read information, choose the three confirmations, join; a pseudonymous participant ID appears.                                                                                                                               |
| Assignment          | Researcher assigns one version once. Use different accounts to review both conditions.                                                                                                                                       |
| Own upload and quiz | Participant explicitly shares their reading's first up to 20,000 characters. Researcher reviews five questions, four choices each, answer key and supporting quotes before approving. No answer key reaches the participant. |
| Session             | Choose an approved reading and/or own task, then Start. Measurement covers only this explicit session. Hidden tabs, idle time, breaks and unselected routes do not count as active work.                                     |
| Baseline            | Plain reader and editable checklist; no reading/AI aids, timer, rings, density, check-ins, breaks or recovery.                                                                                                               |
| FocusFlow           | Reading aids, one highlighted-paragraph sparkle, task timer/rings, density, check-ins and recovery work. Focus mode has a visible exit and Escape restores its trigger.                                                      |
| Large reading       | Enable bionic/line focus, read to the last paragraph, search/copy a distant passage, change sentence/paragraph focus and return from a break. Text stays complete and the action targets the highlighted paragraph.          |
| Finish and assess   | Finish stops measurement and focuses Raw TLX. All six ratings begin unanswered; Performance runs from perfect success to failure. Submitting focuses the remaining quiz, then participation when finished.                   |
| Connection failure  | Explicit saves report failures and allow retry. Background polling failures leave personal reading usable. Offline closure can lose queued activity events.                                                                  |
| Exports             | Check sessions/events/responses CSVs: conditions, all workload ratings, focus quality and completion denominators. No account identity, document/task text, question wording or AI output.                                   |
| Withdrawal          | Default delete policy removes study records/excerpts and excludes the participant from exports. Personal documents/tasks remain. Downloaded exports need separate researcher deletion.                                       |

## Manual accessibility pass

Automation covers axe checks on reading, tasks, consent/assessments and researcher screens in all three themes. Added browser checks cover 320 CSS pixel reader reflow, skip-link focus, mobile dialog Tab containment/Escape/return focus, forced-colors focus indicators, reduced motion, distant-paragraph accessibility-tree text, native search/selection and study form transitions. These checks cannot replace listening to a real screen reader.

Record operating system, browser, assistive technology/version, theme, zoom and result for each check:

- **Keyboard:** start at sign-in, navigate import/reader/tasks/preferences/study with Tab/Shift+Tab and native control keys. Use arrow keys with the reading region focused. Check visible focus, modal forward/reverse wrapping, Escape and restored focus. Open the layout explanation at narrow widths.
- **NVDA with Edge or Firefox:** navigate headings/landmarks, read paragraphs with bionic text on/off, then read-all through off-screen paragraphs of a large upload. Confirm no duplicate/fragmented words and that the last paragraph is discoverable before scrolling. Use browse mode for text and focus mode for reading-region arrow controls.
- **Announcements:** simplification is AI-generated, exposes busy/ready state and retains the original. Scroll-driven focus and each timer second should not chatter; manually chosen reading positions should announce. Check error messages and next-heading focus after consent/assessment/withdrawal.
- **Study forms:** hear workload questions and both scale endpoints, quiz legends/options and consent labels. Submit an incomplete form, recover from errors, and confirm a status refresh preserves unsaved answers.
- **Zoom/themes:** inspect 200%/400% desktop zoom, equivalent 320-pixel width, 32px text, OpenDyslexic, increased spacing, all themes and Windows high contrast. Check outlines and controls around sticky headers/tools/study UI. Research tables have their own horizontal scroll region.
- **Devices:** test a long paragraph and its sparkle on a real touch device in portrait/landscape. Include Safari/VoiceOver or TalkBack if used by participants. Automated runs currently use Edge/Chromium only.

Real screen-reader, zoom and device results remain **pending** until somebody performs and records them.

## Performance design and reproduction

Readings over 50,000 characters or 100 paragraphs use browser-native rendering virtualization: `content-visibility: auto` with estimated/remembered paragraph heights. All source text stays in the DOM and accessibility tree for find, copy and assistive technology. One shared observer defers off-screen bionic formatting and retains it after reveal. Very long paragraphs enhance bounded inline chunks without inserting text or paragraph breaks; sentence observers attach only nearby. Ordinary Latin words use a fast path, and Unicode token segmentation avoids allocating a full grapheme array.

This deliberately virtualizes rendering rather than removing document text from the DOM. It preserves access without a dependency or pagination UI. Initial enhancement/layout work is bounded; total source payload and the eventual number of word spans after reading the entire upload are not. Full document loading remains capped at one million characters. Older browsers without CSS containment render normally; without IntersectionObserver they format eagerly.

Run against a **production** server with a **disposable SQLite database**, separately from development. Never point the fixture runner at real participant data. Terminal one:

```powershell
$env:FOCUSFLOW_DB_PATH='.data/performance-test.sqlite'
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3300
```

Terminal two:

```powershell
$env:PERFORMANCE_REPORT='.data/reader-performance.json'
$env:PERFORMANCE_ASSERT='true'
node scripts/reader-performance.mjs
```

The runner creates synthetic uploads and a device account, never invokes AI and permits only loopback servers. Set `PERFORMANCE_BASE_URL` for another local port or `PLAYWRIGHT_CHANNEL` for an installed Chromium channel. It records first contentful paint, DOM/word-span counts and reader-ready time (hydration plus two animation frames) for three hard navigations with/without bionic formatting. The optional assertion requires every ready sample under 2,000ms.

The [performance report](performance/reader-2026-10-25.json) compares Phase 4 and Phase 5 production builds on this Windows host: Edge/Chromium, 1440×1000, loopback, no network/CPU throttle; assets warm after the first navigation. Extraction/import, development compilation, AI latency, slower hardware and remote hosting are outside this measurement. Repeat cold-cache/throttled tests on participant hardware before freezing.

| Bionic fixture            | Characters | Previous median reader-ready | Phase 5 median reader-ready |
| ------------------------- | ---------- | ---------------------------- | --------------------------- |
| Synthetic 20-page reading | 67,290     | 422ms                        | 115ms                       |
| 1,000 paragraphs          | 838,891    | 4,708ms                      | 323ms                       |
| One very long paragraph   | 907,510    | 7,376ms                      | 648ms                       |

All 18 final samples (with/without bionic formatting) were below 2,000ms; the slowest was 724ms. These are local engineering measurements, not an efficacy result or a promise for every device.

## Automated checks

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:e2e
npm.cmd run build
```

Playwright uses an isolated database and `.data/` compilation folder, preserving a developer's running `.next`. Results are recorded in the completion notes/performance report. Tests use mocked Google responses or manually reviewed questions; verify the configured live provider once during manual review.

Verified on 25 October 2026: lint, strict typecheck, formatting, 96 unit/API tests in 25 files, all 31 Playwright flows, production build, and all 18 production performance samples passed. The browser run includes both study conditions, all-theme axe checks and the sticky-break clearance/fallback checks. Manual assistive-technology and pilot checks remain pending.

## Pilot and freeze

1. Finish the manual accessibility pass and resolve blockers. Review actual course requirements and participant information/contact details with the researcher/instructor; record who reviewed the wording and when. The app makes no approval claims.
2. Pilot with 3–5 consenting adult students, one version each, including both conditions. Document assignment and use their own suitable uploads/tasks. Note content length/difficulty differences without copying document text into observation notes.
3. Observe the combined walkthrough: assistance needed, reading/focus problems, quiz ambiguity, assessment burden, missing events and quality flags. Allow stopping, quiz skipping and withdrawal. Obtain separate permission for recordings; no recording feature is built in.
4. Check CSV intervals, active/idle transitions, denominators, Raw TLX direction, quiz IDs/scores and privacy exclusions. Separate pilot data from main-study results. Own-upload condition averages alone do not establish causation.
5. Fix findings and repeat affected checks. Freeze a Git commit and lockfile; save protocol/consent, metric/prompt versions and model configuration without its key. Disable development condition switching, back up SQLite securely and arrange retention cleanup. Freeze after the pilot findings are accepted.

| Date / build | Profile / condition | Device / browser / assistive technology | Task | Expected / observed | Severity | Owner / fix / retest |
| ------------ | ------------------- | --------------------------------------- | ---- | ------------------- | -------- | -------------------- |
| Pending      |                     |                                         |      |                     |          |                      |

Pending external validation: real screen-reader pass, actual zoom/device checks, intended-device performance, 3–5-student pilot and final freeze. No student sessions or conformance certification are claimed.

## Technical references

- [MDN: content-visibility and accessibility](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/content-visibility#accessibility): off-screen `auto` content remains in the DOM and accessibility tree.
- [W3C: Reflow, SC 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html): 320 CSS pixel review target.
- [W3C: Focus Not Obscured, SC 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html): sticky UI must leave focused controls visible.
- [W3C APG: Modal Dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): Tab containment, Escape and restored focus.
