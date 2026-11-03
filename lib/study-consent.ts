/** Course-study draft. A researcher must review and publish it before enrollment. */
export const courseStudyDraft = {
  title: "FocusFlow — Human Computer Interaction course study",
  consentText: `Purpose
This university Human Computer Interaction course project compares a plain reading/task interface with FocusFlow's optional reading and planning aids. It does not diagnose ADHD or provide medical care, and no benefit is guaranteed.

Taking part
Participation is for students aged 18 or older and is voluntary. Your decision, answers and performance will not affect your grades or access to the app. The researcher assigns one interface version. You choose a researcher-provided reading or your own non-sensitive reading and/or task, explicitly start and finish a study session, and answer six workload ratings and, for reading sessions, a short comprehension quiz. You may pause, skip the quiz or stop at any time. Ask the researcher how long your course session is expected to take.

What is recorded
During an explicit study session we record a participant ID, assigned version, timing and activity counts, use of controls, step completion, workload ratings and quiz responses/scores. Inactivity and tab changes are imperfect activity measures, not proof of attention. Document text, titles, task wording, AI output, passwords and email addresses are excluded from interaction telemetry and research CSV exports. Authentication records remain separate. Data are linked by participant ID in the local database, so they are pseudonymized rather than fully anonymous.

Your uploads and AI
Your library remains private. Requesting a study quiz shares a bounded excerpt of that chosen reading (up to 20,000 characters) with the course researcher for question review. It also permits the researcher to send that excerpt to Google's Gemini API to draft questions. Questions are checked by a researcher before you can take the quiz. Optional FocusFlow AI aids send their selected reading context or assignment brief to Google when requested. Under Google's unpaid-service terms, submitted content and generated responses may be used to improve services and may be processed by human reviewers. Do not submit personal, confidential or sensitive information. You can use the ordinary app without joining this study.

Retention and withdrawal
Study records expire 90 days after consent and are removed at the next retention cleanup; the app must be running or the cleanup command scheduled for this to occur. Personal documents, tasks and app preferences remain until you separately remove them. Choose Withdraw from study to stop future study collection and delete study events, answers and shared quiz excerpts from this app. A minimal withdrawn-enrollment marker is retained to prevent accidental collection. Contact the researcher to request deletion of any already downloaded research exports; this app cannot recall downloaded files. Researchers must keep exports securely and delete them under the same retention policy.

Questions
Ask the student researcher running your session, or contact your HCI course instructor through the university course channel. Review the researcher contact and withdrawal details shown with this information before agreeing. No ethics approval or institutional endorsement is claimed by this software.`,
  researcherContact:
    "Ask the student researcher running your session, or contact your HCI course instructor through your university course channel. Replace this with the course team's preferred contact before opening enrollment.",
  retentionDays: 90,
  withdrawalPolicy:
    "Withdraw from the Study page to stop collection and delete this app's study records, answers and shared quiz excerpts. Personal documents, tasks and preferences remain. A minimal withdrawn marker is retained. Ask the researcher to delete previously downloaded exports; the app cannot recall them.",
  withdrawalAction: "delete" as const,
  enrollmentOpen: false,
};
