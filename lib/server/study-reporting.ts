import "server-only";
import { database } from "@/lib/server/db";
import { purgeExpiredStudyData } from "@/lib/study-retention";
import {
  completionMetrics,
  focusMetrics,
  METRIC_VERSION,
  type StepSnapshot,
} from "@/lib/study-metrics";
import { csvRows, rawTlx, tlxItems, tlxSchema } from "@/lib/study";
import {
  telemetryEventSchema,
  type TelemetryEvent,
} from "@/lib/telemetry-schema";

export async function studyParticipants() {
  await purgeExpiredStudyData(database());
  return await database()
    .prepare(
      'SELECT e.participant_id id,e.assigned_condition condition,e.consent_version "consentVersion",e.consented_at "consentedAt",e.withdrawn_at "withdrawnAt",e.expires_at "expiresAt" FROM study_enrollments e ORDER BY e.consented_at DESC',
    )
    .all();
}
export async function studyQuizQueue() {
  return await database()
    .prepare(
      'SELECT q.id,q.participant_id "participantId",q.status,q.version,q.created_at "createdAt",LENGTH(q.source_excerpt) characters FROM study_quizzes q JOIN study_enrollments e ON e.participant_id=q.participant_id WHERE e.withdrawn_at IS NULL AND e.expires_at>? AND q.expires_at>? ORDER BY q.created_at DESC',
    )
    .all(Date.now(), Date.now());
}
export async function studySessionRows() {
  await purgeExpiredStudyData(database());
  return await database()
    .prepare(
      'SELECT s.id,s.participant_id "participantId",s.started_at "startedAt",s.ended_at "endedAt",ss.*,q.library_id "quiz_library_id" FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id JOIN study_enrollments e ON e.participant_id=s.participant_id LEFT JOIN study_quizzes q ON q.id=ss.quiz_id WHERE e.withdrawn_at IS NULL AND ss.withdrawn_at IS NULL AND e.expires_at>? AND ss.expires_at>? ORDER BY s.started_at DESC',
    )
    .all(Date.now(), Date.now());
}
async function validEvents(sessionId: string) {
  return (
    await database()
      .prepare(
        'SELECT id,type,payload,timestamp,received_at "receivedAt" FROM events WHERE session_id=? ORDER BY timestamp,received_at,id',
      )
      .all(sessionId)
  ).flatMap((row) => {
    try {
      const parsed = telemetryEventSchema.safeParse({
        id: row.id,
        type: row.type,
        payload: JSON.parse(String(row.payload)),
        timestamp: row.timestamp,
        studySessionId: sessionId,
      });
      return parsed.success
        ? [{ event: parsed.data, receivedAt: String(row.receivedAt) }]
        : [];
    } catch {
      return [];
    }
  });
}
export async function sessionMetrics(
  row: Awaited<ReturnType<typeof studySessionRows>>[number],
) {
  const events = await validEvents(String(row.id));
  const activity = events.flatMap(({ event }) =>
    event.type === "study_activity"
      ? [
          {
            at: Date.parse(event.timestamp),
            tabId: event.payload.tabId,
            active: event.payload.active,
          },
        ]
      : [],
  );
  const start = Date.parse(String(row.startedAt));
  const end = row.endedAt ? Date.parse(String(row.endedAt)) : Date.now();
  const focus = focusMetrics(activity, start, end);
  const initial = JSON.parse(String(row.initial_steps)) as StepSnapshot[];
  const final = row.final_steps
    ? (JSON.parse(String(row.final_steps)) as StepSnapshot[])
    : [];
  const completion =
    row.status === "active"
      ? {
          eligibleSteps: initial.filter((step) => !step.completed).length,
          completedSteps: null,
          removedSteps: null,
          completionRate: null,
        }
      : completionMetrics(initial, final);
  const tlx = row.tlx
    ? tlxSchema.safeParse(JSON.parse(String(row.tlx))).data
    : undefined;
  return {
    focus,
    completion,
    tlx,
    rawTlx: tlx ? rawTlx(tlx) : null,
    events: events.length,
  };
}
export async function sessionExport() {
  const rows: unknown[][] = [
    [
      "metric_version",
      "participant_id",
      "session_id",
      "condition",
      "config_version",
      "status",
      "started_at_utc",
      "ended_at_utc",
      "active_seconds",
      "longest_focus_seconds",
      "mean_focus_seconds",
      "focus_bouts",
      "capped_heartbeat_gaps",
      "activity_observations",
      "event_count",
      "eligible_steps",
      "completed_steps",
      "removed_steps",
      "completion_rate",
      ...tlxItems,
      "raw_tlx",
      "quiz_id",
      "quiz_score",
      "quiz_total",
      "quiz_skipped",
      "quiz_library_id",
    ],
  ];
  for (const row of await studySessionRows()) {
    const metrics = await sessionMetrics(row);
    rows.push([
      METRIC_VERSION,
      row.participantId,
      row.id,
      row.condition,
      row.config_version,
      row.status,
      row.startedAt,
      row.endedAt,
      metrics.focus.activeMs / 1000,
      metrics.focus.longestFocusMs / 1000,
      metrics.focus.meanFocusMs / 1000,
      metrics.focus.focusBouts,
      metrics.focus.cappedGaps,
      metrics.focus.observations,
      metrics.events,
      metrics.completion.eligibleSteps,
      metrics.completion.completedSteps,
      metrics.completion.removedSteps,
      metrics.completion.completionRate,
      ...tlxItems.map((item) => metrics.tlx?.[item] ?? null),
      metrics.rawTlx,
      row.quiz_id,
      row.quiz_score,
      row.quiz_id ? 5 : null,
      row.quiz_skipped,
      row.quiz_library_id,
    ]);
  }
  return csvRows(rows);
}
export async function eventExport() {
  const rows: unknown[][] = [
    [
      "participant_id",
      "session_id",
      "condition",
      "event_id",
      "event_type",
      "client_timestamp_utc",
      "received_at_utc",
      "payload_json",
    ],
  ];
  for (const session of await studySessionRows())
    for (const { event, receivedAt } of await validEvents(String(session.id)))
      rows.push([
        session.participantId,
        session.id,
        session.condition,
        event.id,
        event.type,
        event.timestamp,
        receivedAt,
        JSON.stringify(event.payload),
      ]);
  return csvRows(rows);
}
export async function responseExport() {
  const rows: unknown[][] = [
    [
      "participant_id",
      "session_id",
      "condition",
      "quiz_id",
      "answer_1",
      "answer_2",
      "answer_3",
      "answer_4",
      "answer_5",
      "score",
      "skipped",
      "quiz_library_id",
    ],
  ];
  for (const session of await studySessionRows())
    if (session.quiz_id) {
      const answers = session.quiz_answers
        ? (JSON.parse(String(session.quiz_answers)) as number[])
        : [];
      rows.push([
        session.participantId,
        session.id,
        session.condition,
        session.quiz_id,
        ...Array.from({ length: 5 }, (_, index) => answers[index] ?? null),
        session.quiz_score,
        session.quiz_skipped,
        session.quiz_library_id,
      ]);
    }
  return csvRows(rows);
}
export type SafeStudyEvent = TelemetryEvent;
