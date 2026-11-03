import type { Database } from "./server/database-driver.ts";
/** Caller authorizes the study session and owns the surrounding transaction. */
export async function deleteStudySessionRecords(
  db: Database,
  sessionId: string,
) {
  await db.prepare("DELETE FROM study_audit WHERE target_id=?").run(sessionId);
  await db.prepare("DELETE FROM events WHERE session_id=?").run(sessionId);
  await db.prepare("DELETE FROM checkins WHERE session_id=?").run(sessionId);
  await db
    .prepare("DELETE FROM study_sessions WHERE session_id=?")
    .run(sessionId);
  await db.prepare("DELETE FROM sessions WHERE id=?").run(sessionId);
}

/** Operates only on consented study data; personal library/task records are untouched. */
export async function deleteStudyRecords(
  db: Database,
  participantId: string,
  currentEnrollmentOnly = false,
) {
  const sessions =
    "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=?" +
    (currentEnrollmentOnly ? " AND ss.withdrawn_at IS NULL" : "");
  await db
    .prepare(
      `DELETE FROM study_audit WHERE target_id=? OR target_id IN (SELECT id FROM study_quizzes WHERE participant_id=?) OR target_id IN (${sessions})`,
    )
    .run(participantId, participantId, participantId);
  await db
    .prepare(`DELETE FROM events WHERE session_id IN (${sessions})`)
    .run(participantId);
  await db
    .prepare(`DELETE FROM checkins WHERE session_id IN (${sessions})`)
    .run(participantId);
  const ids = await db.prepare(sessions).all(participantId);
  await db
    .prepare(`DELETE FROM study_sessions WHERE session_id IN (${sessions})`)
    .run(participantId);
  for (const row of ids)
    await db
      .prepare("DELETE FROM sessions WHERE id=? AND participant_id=?")
      .run(String(row.id), participantId);
  await db
    .prepare("DELETE FROM study_quizzes WHERE participant_id=?")
    .run(participantId);
}
export async function purgeExpiredStudyData(db: Database, now = Date.now()) {
  // Recheck under the transaction lock before deleting; most page loads need no write lock.
  const expiredParticipants =
    "SELECT participant_id,expires_at FROM study_enrollments e WHERE (e.expires_at<=? AND e.consent_version>0) OR EXISTS(SELECT 1 FROM sessions s JOIN study_sessions ss ON s.id=ss.session_id WHERE s.participant_id=e.participant_id AND ss.expires_at<=?) OR EXISTS(SELECT 1 FROM study_quizzes q WHERE q.participant_id=e.participant_id AND q.expires_at<=?)";
  if (!(await db.prepare(`${expiredParticipants} LIMIT 1`).get(now, now, now)))
    return 0;
  return db.transaction(async () => {
    const expired = await db.prepare(expiredParticipants).all(now, now, now);
    if (!expired.length) return 0;
    for (const row of expired) {
      const participantId = String(row.participant_id);
      if (Number(row.expires_at) <= now) {
        await db
          .prepare("DELETE FROM study_audit WHERE target_id=?")
          .run(participantId);
        await db
          .prepare(
            "UPDATE study_enrollments SET consent_version=0,consent_snapshot='{}',consented_at='',assigned_condition=NULL WHERE participant_id=?",
          )
          .run(participantId);
      }
      // Each enrollment's records keep their own expiry, even if a later period is shorter.
      const sessions = await db
        .prepare(
          "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=? AND ss.expires_at<=?",
        )
        .all(participantId, now);
      for (const session of sessions) {
        await deleteStudySessionRecords(db, String(session.id));
      }
      await db
        .prepare(
          "DELETE FROM study_audit WHERE target_id IN (SELECT id FROM study_quizzes WHERE participant_id=? AND expires_at<=?)",
        )
        .run(participantId, now);
      await db
        .prepare(
          "DELETE FROM study_quizzes WHERE participant_id=? AND expires_at<=?",
        )
        .run(participantId, now);
    }
    return expired.length;
  });
}
