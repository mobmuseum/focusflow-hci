import "server-only";
import { randomUUID } from "node:crypto";
import {
  studyConfigSchema,
  studyReceiptSchema,
  consentReady,
  tlxSchema,
  type StudyConfig,
  type StudyEnrollment,
  type StudySession,
  type StudyStatus,
  type TlxRatings,
} from "@/lib/study";
import type { Identity } from "@/lib/models";
import type { Condition } from "@/lib/condition";
import { database } from "@/lib/server/db";
import { taskRepository } from "@/lib/server/task-repository";
import { repository } from "@/lib/server/repository";
import { isResearcher } from "@/lib/server/study-access";
import { HttpError } from "@/lib/server/http";
import { advanceTimer } from "@/lib/timer";
import { readTaskTimer } from "@/lib/server/task-timer";
import { courseStudyDraft } from "@/lib/study-consent";
import {
  deleteStudyRecords,
  purgeExpiredStudyData,
} from "@/lib/study-retention";

function transaction<T>(run: () => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function pauseStudyTimer(userId: string) {
  const previous = readTaskTimer(userId);
  if (previous?.state === "running") {
    const timer = advanceTimer(previous, "pause", Date.now());
    database()
      .prepare(
        "UPDATE task_timers SET remaining_ms=?,started_at=NULL,state=?,version=? WHERE user_id=?",
      )
      .run(timer.remainingMs, timer.state, timer.version, userId);
  }
}
export function studyAudit(
  researcherId: string,
  action: string,
  targetId: string | null = null,
) {
  database()
    .prepare(
      "INSERT INTO study_audit(id,researcher_id,action,target_id,created_at) VALUES (?,?,?,?,?)",
    )
    .run(
      randomUUID(),
      researcherId,
      action,
      targetId,
      new Date().toISOString(),
    );
}
export const studyRepository = {
  config(): StudyConfig {
    const row = database()
      .prepare("SELECT version,config FROM study_config WHERE id=1")
      .get();
    return {
      ...studyConfigSchema.parse(
        row ? JSON.parse(String(row.config)) : courseStudyDraft,
      ),
      version: Number(row?.version ?? 0),
    };
  },
  saveConfig(researcherId: string, raw: unknown, version: number) {
    const config = studyConfigSchema.parse(raw);
    return transaction(() => {
      if (this.config().version !== version)
        throw new HttpError(
          409,
          "Study settings changed. Reload before saving.",
        );
      if (
        database()
          .prepare(
            "SELECT session_id FROM study_sessions WHERE status='active' LIMIT 1",
          )
          .get()
      )
        throw new HttpError(
          409,
          "Finish active study sessions before changing the protocol.",
        );
      if (config.enrollmentOpen && !consentReady(config))
        throw new HttpError(
          400,
          "Complete the consent and privacy information before opening enrollment.",
        );
      database()
        .prepare(
          "INSERT INTO study_config(id,version,config) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,config=excluded.config",
        )
        .run(version + 1, JSON.stringify(config));
      studyAudit(researcherId, "config_saved");
      return this.config();
    });
  },
  enrollment(participantId: string): StudyEnrollment | null {
    const row = database()
      .prepare(
        "SELECT consent_version consentVersion,assigned_condition assignedCondition,withdrawn_at withdrawnAt,expires_at expiresAt FROM study_enrollments WHERE participant_id=?",
      )
      .get(participantId);
    return row ? ({ ...row } as unknown as StudyEnrollment) : null;
  },
  session(participantId: string, id: string): StudySession | null {
    const row = database()
      .prepare(
        "SELECT s.id,ss.condition,s.document_id docId,ss.task_id taskId,s.started_at startedAt,s.ended_at endedAt,ss.status,ss.tlx,ss.quiz_id quizId,ss.quiz_score quizScore,ss.quiz_skipped quizSkipped FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=? AND s.id=?",
      )
      .get(participantId, id);
    return row
      ? ({
          ...row,
          tlx: row.tlx ? tlxSchema.parse(JSON.parse(String(row.tlx))) : null,
          quizSkipped: !!row.quizSkipped,
        } as unknown as StudySession)
      : null;
  },
  current(participantId: string): StudySession | null {
    const row = database()
      .prepare(
        "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=? AND ss.status IN ('active','assessment') ORDER BY s.started_at DESC LIMIT 1",
      )
      .get(participantId);
    return row ? this.session(participantId, String(row.id)) : null;
  },
  status(identity: Identity): StudyStatus {
    purgeExpiredStudyData(database());
    const receiptRow = database()
      .prepare(
        "SELECT consent_snapshot FROM study_enrollments WHERE participant_id=?",
      )
      .get(identity.participant.id);
    const receipt = receiptRow
      ? (studyReceiptSchema.safeParse(
          JSON.parse(String(receiptRow.consent_snapshot)),
        ).data ?? null)
      : null;
    return {
      serverNow: Date.now(),
      config: this.config(),
      receipt,
      enrollment: this.enrollment(identity.participant.id),
      session: this.current(identity.participant.id),
      participantId: identity.participant.id,
      researcher: isResearcher(identity.userId),
    };
  },
  consent(identity: Identity, version: number) {
    return transaction(() => {
      const config = this.config();
      if (
        !config.enrollmentOpen ||
        !consentReady(config) ||
        config.version !== version
      )
        throw new HttpError(
          409,
          "The study information changed or enrollment is closed. Review it again.",
        );
      const old = this.enrollment(identity.participant.id);
      if (old?.withdrawnAt)
        throw new HttpError(409, "This enrollment has been withdrawn.");
      if (old?.consentVersion === version && old.expiresAt > Date.now()) return;
      database()
        .prepare(
          "INSERT INTO study_enrollments(participant_id,consent_version,consent_snapshot,consented_at,expires_at) VALUES (?,?,?,?,?) ON CONFLICT(participant_id) DO UPDATE SET consent_version=excluded.consent_version,consent_snapshot=excluded.consent_snapshot,consented_at=excluded.consented_at,expires_at=excluded.expires_at",
        )
        .run(
          identity.participant.id,
          config.version,
          JSON.stringify(config),
          new Date().toISOString(),
          Date.now() + config.retentionDays! * 86400000,
        );
    });
  },
  eligible(participantId: string) {
    const enrollment = this.enrollment(participantId);
    if (
      !enrollment ||
      enrollment.withdrawnAt ||
      enrollment.expiresAt <= Date.now()
    )
      throw new HttpError(403, "An active study consent is required.");
    return enrollment;
  },
  assign(researcherId: string, participantId: string, condition: Condition) {
    return transaction(() => {
      const enrollment = this.eligible(participantId);
      if (enrollment.assignedCondition === condition) return;
      if (
        enrollment.assignedCondition &&
        enrollment.assignedCondition !== condition
      )
        throw new HttpError(
          409,
          "This participant already has a condition. This study uses one version per participant.",
        );
      database()
        .prepare(
          "UPDATE study_enrollments SET assigned_condition=? WHERE participant_id=?",
        )
        .run(condition, participantId);
      const row = database()
        .prepare("SELECT user_id FROM participants WHERE id=?")
        .get(participantId)!;
      pauseStudyTimer(String(row.user_id));
      database()
        .prepare(
          "UPDATE sessions SET ended_at=? WHERE participant_id=? AND ended_at IS NULL",
        )
        .run(new Date().toISOString(), participantId);
      database()
        .prepare("UPDATE participants SET condition=? WHERE id=?")
        .run(condition, participantId);
      studyAudit(researcherId, `assigned_${condition}`, participantId);
    });
  },
  start(
    identity: Identity,
    input: { docId: string | null; taskId: string | null },
  ) {
    return transaction(() => {
      const enrollment = this.eligible(identity.participant.id);
      if (!enrollment.assignedCondition)
        throw new HttpError(
          409,
          "Wait for the researcher to assign your condition.",
        );
      if (enrollment.consentVersion !== this.config().version)
        throw new HttpError(
          409,
          "Please review the updated study information first.",
        );
      if (this.current(identity.participant.id))
        throw new HttpError(
          409,
          "Finish your existing session and assessment first.",
        );
      if (input.docId && !repository.document(identity.userId, input.docId))
        throw new HttpError(404, "Document not found.");
      const task = input.taskId
        ? taskRepository.get(identity.userId, input.taskId)
        : null;
      if (input.taskId && !task) throw new HttpError(404, "Task not found.");
      if (
        input.docId &&
        !database()
          .prepare(
            "SELECT id FROM study_quizzes WHERE participant_id=? AND document_id=? AND status='approved' AND expires_at>? LIMIT 1",
          )
          .get(identity.participant.id, input.docId, Date.now())
      )
        throw new HttpError(
          409,
          "Request a quiz and wait for researcher review before starting a reading session.",
        );
      const quiz = input.docId
        ? database()
            .prepare(
              "SELECT id FROM study_quizzes WHERE participant_id=? AND document_id=? AND status='approved' AND expires_at>? ORDER BY reviewed_at DESC LIMIT 1",
            )
            .get(identity.participant.id, input.docId, Date.now())
        : null;
      database()
        .prepare(
          "UPDATE sessions SET ended_at=? WHERE participant_id=? AND ended_at IS NULL",
        )
        .run(new Date().toISOString(), identity.participant.id);
      const id = randomUUID();
      database()
        .prepare(
          "INSERT INTO sessions(id,participant_id,document_id,started_at) VALUES (?,?,?,?)",
        )
        .run(
          id,
          identity.participant.id,
          input.docId,
          new Date().toISOString(),
        );
      database()
        .prepare(
          "INSERT INTO study_sessions(session_id,condition,config_version,task_id,initial_steps,status,quiz_id,expires_at) VALUES (?,?,?,?,?,'active',?,?)",
        )
        .run(
          id,
          enrollment.assignedCondition,
          enrollment.consentVersion,
          input.taskId,
          JSON.stringify(
            task?.steps.map(({ id, completed }) => ({ id, completed })) ?? [],
          ),
          quiz ? String(quiz.id) : null,
          enrollment.expiresAt,
        );
      return this.session(identity.participant.id, id)!;
    });
  },
  finish(identity: Identity, id: string) {
    return transaction(() => {
      this.eligible(identity.participant.id);
      const session = this.session(identity.participant.id, id);
      if (!session) throw new HttpError(404, "Session not found.");
      if (session.status !== "active") return session;
      const task = session.taskId
        ? taskRepository.get(identity.userId, session.taskId)
        : null;
      database()
        .prepare("UPDATE sessions SET ended_at=? WHERE id=?")
        .run(new Date().toISOString(), id);
      database()
        .prepare(
          "UPDATE study_sessions SET status='assessment',final_steps=? WHERE session_id=?",
        )
        .run(
          JSON.stringify(
            task?.steps.map(({ id, completed }) => ({ id, completed })) ?? [],
          ),
          id,
        );
      pauseStudyTimer(identity.userId);
      return this.session(identity.participant.id, id)!;
    });
  },
  saveTlx(identity: Identity, id: string, raw: TlxRatings) {
    return transaction(() => {
      this.eligible(identity.participant.id);
      const session = this.session(identity.participant.id, id);
      if (!session || session.status !== "assessment")
        throw new HttpError(
          409,
          "Finish an active session before answering the workload form.",
        );
      if (session.tlx)
        throw new HttpError(
          409,
          "The workload form has already been submitted.",
        );
      database()
        .prepare("UPDATE study_sessions SET tlx=? WHERE session_id=?")
        .run(JSON.stringify(tlxSchema.parse(raw)), id);
      this.completeIfReady(identity.participant.id, id);
    });
  },
  abandon(identity: Identity, id: string) {
    return transaction(() => {
      const session = this.session(identity.participant.id, id);
      if (!session || !["active", "assessment"].includes(session.status))
        return;
      const task = session.taskId
        ? taskRepository.get(identity.userId, session.taskId)
        : null;
      database()
        .prepare("UPDATE sessions SET ended_at=COALESCE(ended_at,?) WHERE id=?")
        .run(new Date().toISOString(), id);
      database()
        .prepare(
          "UPDATE study_sessions SET status='abandoned',final_steps=COALESCE(final_steps,?) WHERE session_id=?",
        )
        .run(
          JSON.stringify(
            task?.steps.map(({ id, completed }) => ({ id, completed })) ?? [],
          ),
          id,
        );
      pauseStudyTimer(identity.userId);
    });
  },
  completeIfReady(participantId: string, id: string) {
    const session = this.session(participantId, id);
    if (
      session?.tlx &&
      (!session.quizId || session.quizScore !== null || session.quizSkipped)
    )
      database()
        .prepare(
          "UPDATE study_sessions SET status='completed' WHERE session_id=?",
        )
        .run(id);
  },
  withdraw(identity: Identity) {
    return transaction(() => {
      const row = database()
        .prepare(
          "SELECT consent_snapshot FROM study_enrollments WHERE participant_id=?",
        )
        .get(identity.participant.id);
      if (!row) throw new HttpError(404, "Study enrollment not found.");
      const config = studyReceiptSchema.safeParse(
        JSON.parse(String(row.consent_snapshot)),
      );
      pauseStudyTimer(identity.userId);
      if (config.success && config.data.withdrawalAction === "retain") {
        database()
          .prepare(
            "UPDATE study_sessions SET status='abandoned' WHERE session_id IN (SELECT id FROM sessions WHERE participant_id=?) AND status IN ('active','assessment')",
          )
          .run(identity.participant.id);
        database()
          .prepare(
            "UPDATE sessions SET ended_at=? WHERE participant_id=? AND ended_at IS NULL",
          )
          .run(new Date().toISOString(), identity.participant.id);
        database()
          .prepare("DELETE FROM study_quizzes WHERE participant_id=?")
          .run(identity.participant.id);
      } else deleteStudyRecords(database(), identity.participant.id);
      database()
        .prepare(
          "UPDATE study_enrollments SET withdrawn_at=?,consent_version=0,consent_snapshot='{}',consented_at='',assigned_condition=NULL WHERE participant_id=?",
        )
        .run(new Date().toISOString(), identity.participant.id);
    });
  },
};
