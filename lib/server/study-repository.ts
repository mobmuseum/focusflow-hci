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
  deleteStudySessionRecords,
  purgeExpiredStudyData,
} from "@/lib/study-retention";

function transaction<T>(run: () => Promise<T>): Promise<T> {
  return database().transaction(run);
}
export async function pauseStudyTimer(userId: string) {
  const previous = await readTaskTimer(userId);
  if (previous?.state === "running") {
    const timer = advanceTimer(previous, "pause", Date.now());
    await database()
      .prepare(
        "UPDATE task_timers SET remaining_ms=?,started_at=NULL,state=?,version=? WHERE user_id=?",
      )
      .run(timer.remainingMs, timer.state, timer.version, userId);
  }
}
export async function studyAudit(
  researcherId: string,
  action: string,
  targetId: string | null = null,
) {
  await database()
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
  async config(): Promise<StudyConfig> {
    const row = await database()
      .prepare("SELECT version,config FROM study_config WHERE id=1")
      .get();
    return {
      ...studyConfigSchema.parse(
        row ? JSON.parse(String(row.config)) : courseStudyDraft,
      ),
      version: Number(row?.version ?? 0),
    };
  },
  async saveConfig(researcherId: string, raw: unknown, version: number) {
    const config = studyConfigSchema.parse(raw);
    return await transaction(async () => {
      if ((await this.config()).version !== version)
        throw new HttpError(
          409,
          "Study settings changed. Reload before saving.",
        );
      if (
        await database()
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
      await database()
        .prepare(
          "INSERT INTO study_config(id,version,config) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,config=excluded.config",
        )
        .run(version + 1, JSON.stringify(config));
      await studyAudit(researcherId, "config_saved");
      return await this.config();
    });
  },
  async enrollment(participantId: string): Promise<StudyEnrollment | null> {
    const row = await database()
      .prepare(
        'SELECT consent_version "consentVersion",assigned_condition "assignedCondition",withdrawn_at "withdrawnAt",expires_at "expiresAt" FROM study_enrollments WHERE participant_id=?',
      )
      .get(participantId);
    return row ? ({ ...row } as unknown as StudyEnrollment) : null;
  },
  async session(
    participantId: string,
    id: string,
  ): Promise<StudySession | null> {
    const row = await database()
      .prepare(
        'SELECT s.id,ss.condition,s.document_id "docId",ss.task_id "taskId",s.started_at "startedAt",s.ended_at "endedAt",ss.status,ss.tlx,ss.quiz_id "quizId",ss.quiz_score "quizScore",ss.quiz_skipped "quizSkipped" FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=? AND s.id=?',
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
  async current(participantId: string): Promise<StudySession | null> {
    const row = await database()
      .prepare(
        "SELECT s.id FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id WHERE s.participant_id=? AND ss.status IN ('active','assessment') ORDER BY s.started_at DESC LIMIT 1",
      )
      .get(participantId);
    return row ? await this.session(participantId, String(row.id)) : null;
  },
  async status(identity: Identity): Promise<StudyStatus> {
    await purgeExpiredStudyData(database());
    const receiptRow = await database()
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
      config: await this.config(),
      receipt,
      enrollment: await this.enrollment(identity.participant.id),
      session: await this.current(identity.participant.id),
      participantId: identity.participant.id,
      researcher: await isResearcher(identity.userId),
    };
  },
  async consent(
    identity: Identity,
    version: number,
    action: "consent" | "rejoin" = "consent",
  ) {
    return await transaction(async () => {
      const config = await this.config();
      if (
        !config.enrollmentOpen ||
        !consentReady(config) ||
        config.version !== version
      )
        throw new HttpError(
          409,
          "The study information changed or enrollment is closed. Review it again.",
        );
      const old = await this.enrollment(identity.participant.id);
      if (old?.withdrawnAt && action !== "rejoin")
        throw new HttpError(
          409,
          "Choose Rejoin study and give fresh consent to participate again.",
        );
      if (action === "rejoin") {
        if (!old?.withdrawnAt)
          throw new HttpError(
            409,
            "Only a withdrawn enrollment can rejoin the study. Refresh your study status.",
          );
        // Also preserve withdrawal markers created before the rejoin feature was installed.
        await database()
          .prepare(
            "INSERT INTO study_withdrawals(participant_id,withdrawn_at) VALUES (?,?) ON CONFLICT DO NOTHING",
          )
          .run(identity.participant.id, old.withdrawnAt);
        await database()
          .prepare(
            "UPDATE study_enrollments SET withdrawn_at=NULL,assigned_condition=NULL WHERE participant_id=?",
          )
          .run(identity.participant.id);
      }
      if (
        action === "consent" &&
        old?.consentVersion === version &&
        old.expiresAt > Date.now()
      )
        return;
      await database()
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
  async eligible(participantId: string) {
    const enrollment = await this.enrollment(participantId);
    if (
      !enrollment ||
      enrollment.withdrawnAt ||
      enrollment.expiresAt <= Date.now()
    )
      throw new HttpError(403, "An active study consent is required.");
    return enrollment;
  },
  async assign(
    researcherId: string,
    participantId: string,
    condition: Condition,
  ) {
    return await transaction(async () => {
      const enrollment = await this.eligible(participantId);
      if (enrollment.assignedCondition === condition) return;
      if (
        enrollment.assignedCondition &&
        enrollment.assignedCondition !== condition
      )
        throw new HttpError(
          409,
          "This participant already has a condition. This study uses one version per participant.",
        );
      await database()
        .prepare(
          "UPDATE study_enrollments SET assigned_condition=? WHERE participant_id=?",
        )
        .run(condition, participantId);
      await studyAudit(researcherId, `assigned_${condition}`, participantId);
    });
  },
  async start(
    identity: Identity,
    input: { docId: string | null; taskId: string | null },
  ) {
    return await transaction(async () => {
      const enrollment = await this.eligible(identity.participant.id);
      if (!enrollment.assignedCondition)
        throw new HttpError(
          409,
          "Wait for the researcher to assign your condition.",
        );
      if (enrollment.consentVersion !== (await this.config()).version)
        throw new HttpError(
          409,
          "Please review the updated study information first.",
        );
      if (await this.current(identity.participant.id))
        throw new HttpError(
          409,
          "Finish your existing session and assessment first.",
        );
      if (
        input.docId &&
        !(await repository.document(identity.userId, input.docId))
      )
        throw new HttpError(404, "Document not found.");
      const task = input.taskId
        ? await taskRepository.get(identity.userId, input.taskId)
        : null;
      if (input.taskId && !task) throw new HttpError(404, "Task not found.");
      if (
        input.docId &&
        !(await database()
          .prepare(
            "SELECT id FROM study_quizzes WHERE participant_id=? AND document_id=? AND status='approved' AND expires_at>? LIMIT 1",
          )
          .get(identity.participant.id, input.docId, Date.now()))
      )
        throw new HttpError(
          409,
          "Request a quiz and wait for researcher review before starting a reading session.",
        );
      const quiz = input.docId
        ? await database()
            .prepare(
              "SELECT id FROM study_quizzes WHERE participant_id=? AND document_id=? AND status='approved' AND expires_at>? ORDER BY reviewed_at DESC LIMIT 1",
            )
            .get(identity.participant.id, input.docId, Date.now())
        : null;
      await database()
        .prepare(
          "UPDATE sessions SET ended_at=? WHERE participant_id=? AND ended_at IS NULL",
        )
        .run(new Date().toISOString(), identity.participant.id);
      await pauseStudyTimer(identity.userId);
      const id = randomUUID();
      await database()
        .prepare(
          "INSERT INTO sessions(id,participant_id,document_id,started_at) VALUES (?,?,?,?)",
        )
        .run(
          id,
          identity.participant.id,
          input.docId,
          new Date().toISOString(),
        );
      await database()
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
      return (await this.session(identity.participant.id, id))!;
    });
  },
  async finish(identity: Identity, id: string) {
    return await transaction(async () => {
      await this.eligible(identity.participant.id);
      const session = await this.session(identity.participant.id, id);
      if (!session) throw new HttpError(404, "Session not found.");
      if (session.status !== "active") return session;
      const task = session.taskId
        ? await taskRepository.get(identity.userId, session.taskId)
        : null;
      await database()
        .prepare("UPDATE sessions SET ended_at=? WHERE id=?")
        .run(new Date().toISOString(), id);
      await database()
        .prepare(
          "UPDATE study_sessions SET status='assessment',final_steps=? WHERE session_id=?",
        )
        .run(
          JSON.stringify(
            task?.steps.map(({ id, completed }) => ({ id, completed })) ?? [],
          ),
          id,
        );
      await pauseStudyTimer(identity.userId);
      return (await this.session(identity.participant.id, id))!;
    });
  },
  async saveTlx(identity: Identity, id: string, raw: TlxRatings) {
    return await transaction(async () => {
      await this.eligible(identity.participant.id);
      const session = await this.session(identity.participant.id, id);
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
      await database()
        .prepare("UPDATE study_sessions SET tlx=? WHERE session_id=?")
        .run(JSON.stringify(tlxSchema.parse(raw)), id);
      await this.completeIfReady(identity.participant.id, id);
    });
  },
  async abandon(identity: Identity, id: string) {
    return await transaction(async () => {
      const session = await this.session(identity.participant.id, id);
      if (!session || !["active", "assessment"].includes(session.status))
        return;
      const task = session.taskId
        ? await taskRepository.get(identity.userId, session.taskId)
        : null;
      await database()
        .prepare("UPDATE sessions SET ended_at=COALESCE(ended_at,?) WHERE id=?")
        .run(new Date().toISOString(), id);
      await database()
        .prepare(
          "UPDATE study_sessions SET status='abandoned',final_steps=COALESCE(final_steps,?) WHERE session_id=?",
        )
        .run(
          JSON.stringify(
            task?.steps.map(({ id, completed }) => ({ id, completed })) ?? [],
          ),
          id,
        );
      await pauseStudyTimer(identity.userId);
    });
  },
  async deleteSession(researcherId: string, id: string) {
    return await transaction(async () => {
      if (!(await isResearcher(researcherId)))
        throw new HttpError(403, "Researcher access is required.");
      const row = await database()
        .prepare(
          "SELECT p.user_id,ss.status FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id JOIN participants p ON p.id=s.participant_id WHERE s.id=?",
        )
        .get(id);
      if (!row) throw new HttpError(404, "Study session not found.");
      if (row.status === "active") await pauseStudyTimer(String(row.user_id));
      await deleteStudySessionRecords(database(), id);
      await studyAudit(researcherId, "session_deleted", id);
    });
  },
  async completeIfReady(participantId: string, id: string) {
    const session = await this.session(participantId, id);
    if (
      session?.tlx &&
      (!session.quizId || session.quizScore !== null || session.quizSkipped)
    )
      await database()
        .prepare(
          "UPDATE study_sessions SET status='completed' WHERE session_id=?",
        )
        .run(id);
  },
  async withdraw(identity: Identity) {
    return await transaction(async () => {
      const row = await database()
        .prepare(
          "SELECT consent_snapshot,withdrawn_at FROM study_enrollments WHERE participant_id=?",
        )
        .get(identity.participant.id);
      if (!row) throw new HttpError(404, "Study enrollment not found.");
      if (row.withdrawn_at) return;
      const config = studyReceiptSchema.safeParse(
        JSON.parse(String(row.consent_snapshot)),
      );
      await pauseStudyTimer(identity.userId);
      if (config.success && config.data.withdrawalAction === "retain") {
        await database()
          .prepare(
            "UPDATE study_sessions SET status='abandoned' WHERE session_id IN (SELECT id FROM sessions WHERE participant_id=?) AND status IN ('active','assessment')",
          )
          .run(identity.participant.id);
        await database()
          .prepare(
            "UPDATE sessions SET ended_at=? WHERE participant_id=? AND ended_at IS NULL",
          )
          .run(new Date().toISOString(), identity.participant.id);
        await database()
          .prepare("DELETE FROM study_quizzes WHERE participant_id=?")
          .run(identity.participant.id);
      } else
        await deleteStudyRecords(database(), identity.participant.id, true);
      const withdrawnAt = new Date().toISOString();
      await database()
        .prepare(
          "UPDATE study_sessions SET withdrawn_at=? WHERE withdrawn_at IS NULL AND session_id IN (SELECT id FROM sessions WHERE participant_id=?)",
        )
        .run(withdrawnAt, identity.participant.id);
      await database()
        .prepare(
          "INSERT INTO study_withdrawals(participant_id,withdrawn_at) VALUES (?,?) ON CONFLICT DO NOTHING",
        )
        .run(identity.participant.id, withdrawnAt);
      await database()
        .prepare(
          "UPDATE study_enrollments SET withdrawn_at=?,consent_version=0,consent_snapshot='{}',consented_at='',assigned_condition=NULL WHERE participant_id=?",
        )
        .run(withdrawnAt, identity.participant.id);
    });
  },
};
