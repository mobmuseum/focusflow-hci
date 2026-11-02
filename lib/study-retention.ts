import type { Database } from "./server/database-driver.ts";
/** Operates only on consented study data; personal library/task records are untouched. */
export async function deleteStudyRecords(db: Database, participantId: string) {
  await db
    .prepare(
      "DELETE FROM study_audit WHERE target_id=? OR target_id IN (SELECT id FROM study_quizzes WHERE participant_id=?) OR target_id IN (SELECT id FROM sessions WHERE participant_id=?)",
    )
    .run(participantId, participantId, participantId);
  const sessions =
    "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=?";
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
    "SELECT participant_id FROM study_enrollments e WHERE expires_at<=? AND (consent_version>0 OR EXISTS(SELECT 1 FROM sessions s JOIN study_sessions ss ON s.id=ss.session_id WHERE s.participant_id=e.participant_id) OR EXISTS(SELECT 1 FROM study_quizzes q WHERE q.participant_id=e.participant_id))";
  if (!(await db.prepare(`${expiredParticipants} LIMIT 1`).get(now))) return 0;
  return db.transaction(async () => {
    const expired = await db.prepare(expiredParticipants).all(now);
    if (!expired.length) return 0;
    for (const row of expired) {
      await deleteStudyRecords(db, String(row.participant_id));
      await db
        .prepare(
          "UPDATE study_enrollments SET consent_version=0,consent_snapshot='{}',consented_at='',assigned_condition=NULL WHERE participant_id=?",
        )
        .run(String(row.participant_id));
    }
    return expired.length;
  });
}
