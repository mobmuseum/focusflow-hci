# Rainwater study materials, version 1

Give both groups the identical reading. [reading.txt](reading.txt) is the canonical text for FocusFlow and Baseline. [reading.pdf](reading.pdf) is the one-page A4 participant handout; [reading.html](reading.html) is an accessible reading/print alternative. Participant reading files contain no questions, answers or condition-specific formatting.

Researcher setup:

1. In Researcher workspace → Saved quiz library → Upload a reading, choose [reading.txt](reading.txt) or [reading.pdf](reading.pdf). Check the extracted text, set the title to “How Cities Manage Rainwater”, confirm permission to share it and save.
2. In the shared reading review, use “Import questions JSON” to load [quiz-library.json](quiz-library.json). Review the five questions, answers and evidence, check the review confirmation and choose “Approve reviewed quiz”. Approve once before participants join; this workflow makes no Gemini drafting call. You can also write questions manually or explicitly request an AI draft.
3. Have each participant consent and assign their condition. On the Study page, they choose the approved passage under “Prepared study reading” and select “Use prepared reading”. The app creates their own document and approved quiz copy, ready to start without another upload or researcher review. Alternatively, a new request for an identical personal upload can use the centrally approved quiz; the complete passage must match, allowing whitespace differences.
4. Start the study reading session. After finishing, complete the same Raw TLX assessment and quiz in each condition. Use the same timing and reading-access instructions in both groups. The quiz screen does not display the passage, but personal documents remain accessible through navigation; decide whether rereading is allowed and apply that instruction consistently.
5. Export sessions and responses. Quiz score is the number correct out of five. Raw TLX is the unweighted mean of six 0–100 ratings; lower scores indicate lower reported workload. `quiz_library_id` identifies unchanged copies of this saved question set. Any researcher edits to copied content clear that ID; approve and save a new version for deliberate revisions.

[quiz.md](quiz.md) is a separate printable participant quiz; [answer-key.md](answer-key.md) is researcher-only. Do not upload the quiz, key or JSON as the participant reading. The library retains researcher-uploaded/imported common readings, questions and evidence until a researcher deletes them. Approved pairs are fixed; upload a new entry for revisions. Deleting a shared entry removes it from future selection while preserving existing participant copies and scores. Saving a participant-derived quiz retains only its questions, evidence and fingerprint until a researcher uploads a matching common reading. Participant excerpts and outcomes retain their existing withdrawal/retention rules.

The passage and questions are original materials prepared for this study, not a validated instrument. Pilot the reading time, question clarity and score distribution before collecting the final sample; freeze the same version for both groups. Random or balanced allocation, prior topic knowledge and a fixed procedure affect how confidently group differences can be interpreted. Report the actual assignment method and Raw TLX scoring in the paper.

Factual references (checked 4 November 2026; links are kept outside the participant passage):

- [US EPA: Soak Up the Rain — What's the Problem?](https://www.epa.gov/soakuptherain/soak-rain-whats-problem) supports the opening explanation of hard surfaces, runoff, pollutants and flooding.
- [US EPA: Addressing Combined Sewer Overflows Using Green Infrastructure](https://www.epa.gov/green-infrastructure/addressing-combined-sewer-overflows-using-green-infrastructure) supports the discussion of sewer capacity and reducing or slowing inflow, and the combined approach.
- [US EPA: Types of Green Infrastructure](https://www.epa.gov/green-infrastructure/types-green-infrastructure) supports the explanation of rain gardens, permeable pavement and rainwater storage.
- [NYC DEP: Rain Garden Stewardship Manual](https://www.nyc.gov/assets/dep/downloads/pdf/water/stormwater/green-infrastructure/rain-garden-stewardship-manual.pdf) supports rain garden drainage and overflow.
- [US EPA: Green Infrastructure Installation, Operation, and Maintenance](https://www.epa.gov/green-infrastructure/green-infrastructure-installation-operation-and-maintenance) supports the maintenance paragraph.

Regenerate the PDF, accessible HTML, quiz JSON and researcher documents with `node scripts/create-rainwater-materials.mjs` (requires the installed headless Edge browser used by the project's Playwright tests).
