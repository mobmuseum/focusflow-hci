import type { DatabaseSync } from "node:sqlite";
/** Operates only on consented study data; personal library/task records are untouched. */
export function deleteStudyRecords(db: DatabaseSync, participantId: string) {
  db.prepare(
    "DELETE FROM study_audit WHERE target_id=? OR target_id IN (SELECT id FROM study_quizzes WHERE participant_id=?) OR target_id IN (SELECT id FROM sessions WHERE participant_id=?)",
  ).run(participantId, participantId, participantId);
  const sessions =
    "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=?";
  db.prepare(`DELETE FROM events WHERE session_id IN (${sessions})`).run(
    participantId,
  );
  db.prepare(`DELETE FROM checkins WHERE session_id IN (${sessions})`).run(
    participantId,
  );
  const ids = db.prepare(sessions).all(participantId);
  db.prepare(
    `DELETE FROM study_sessions WHERE session_id IN (${sessions})`,
  ).run(participantId);
  for (const row of ids)
    db.prepare("DELETE FROM sessions WHERE id=? AND participant_id=?").run(
      String(row.id),
      participantId,
    );
  db.prepare("DELETE FROM study_quizzes WHERE participant_id=?").run(
    participantId,
  );
}
export function purgeExpiredStudyData(db: DatabaseSync, now = Date.now()) {
  if (
    !db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='study_enrollments'",
      )
      .get()
  )
    return 0;
  const expired = db
    .prepare(
      "SELECT participant_id FROM study_enrollments e WHERE expires_at<=? AND (consent_version>0 OR EXISTS(SELECT 1 FROM sessions s JOIN study_sessions ss ON s.id=ss.session_id WHERE s.participant_id=e.participant_id) OR EXISTS(SELECT 1 FROM study_quizzes q WHERE q.participant_id=e.participant_id))",
    )
    .all(now);
  if (!expired.length) return 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of expired) {
      deleteStudyRecords(db, String(row.participant_id));
      db.prepare(
        "UPDATE study_enrollments SET consent_version=0,consent_snapshot='{}',consented_at='',assigned_condition=NULL WHERE participant_id=?",
      ).run(String(row.participant_id));
    }
    db.exec("COMMIT");
    return expired.length;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
