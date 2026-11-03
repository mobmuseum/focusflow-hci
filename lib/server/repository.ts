import "server-only";
import type { Condition } from "@/lib/condition";
import type { DocumentSummary, Identity, ReadingDocument } from "@/lib/models";
import { settingsSchema, type ReaderSettings } from "@/lib/settings";
import type { TelemetryEvent } from "@/lib/telemetry-schema";
import { database } from "@/lib/server/db";

export interface Repository {
  identity(userId: string): Promise<Identity | null>;
  settings(userId: string): Promise<ReaderSettings>;
  saveSettings(userId: string, settings: ReaderSettings): Promise<void>;
  listDocuments(userId: string): Promise<DocumentSummary[]>;
  document(userId: string, id: string): Promise<ReadingDocument | null>;
  saveDocument(userId: string, document: ReadingDocument): Promise<void>;
  ingest(
    participantId: string,
    condition: Condition | null,
    events: TelemetryEvent[],
  ): Promise<void>;
}

export const repository: Repository = {
  async identity(userId) {
    const row = await database()
      .prepare(
        'SELECT u.id "userId", u.display_name "displayName", p.id "participantId", CASE WHEN EXISTS(SELECT 1 FROM study_enrollments e WHERE e.participant_id=p.id) THEN \'focusflow\' ELSE p.condition END condition, EXISTS(SELECT 1 FROM study_roles r WHERE r.user_id=u.id) researcher FROM users u JOIN participants p ON p.user_id = u.id WHERE u.id = ?',
      )
      .get(userId);
    return row
      ? {
          userId: String(row.userId),
          displayName: String(row.displayName),
          researcher: !!row.researcher,
          participant: {
            id: String(row.participantId),
            condition: row.condition as Condition,
          },
        }
      : null;
  },
  async settings(userId) {
    const row = await database()
      .prepare("SELECT settings FROM users WHERE id = ?")
      .get(userId);
    return settingsSchema.parse(row ? JSON.parse(String(row.settings)) : {});
  },
  async saveSettings(userId, settings) {
    await database()
      .prepare("UPDATE users SET settings = ? WHERE id = ?")
      .run(JSON.stringify(settingsSchema.parse(settings)), userId);
  },
  async listDocuments(userId) {
    return (
      await database()
        .prepare(
          'SELECT id, title, format, character_count "characterCount", page_count "pageCount", created_at "createdAt" FROM documents WHERE user_id = ? ORDER BY created_at DESC',
        )
        .all(userId)
    ).map((row) => ({ ...row })) as unknown as DocumentSummary[];
  },
  async document(userId, id) {
    const row = await database()
      .prepare(
        'SELECT id, title, format, paragraphs, character_count "characterCount", page_count "pageCount", created_at "createdAt" FROM documents WHERE id = ? AND user_id = ?',
      )
      .get(id, userId);
    return row
      ? ({
          ...row,
          paragraphs: JSON.parse(String(row.paragraphs)),
        } as unknown as ReadingDocument)
      : null;
  },
  async saveDocument(userId, doc) {
    await database()
      .prepare(
        "INSERT INTO documents (id,user_id,title,format,paragraphs,character_count,page_count,created_at) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(
        doc.id,
        userId,
        doc.title,
        doc.format,
        JSON.stringify(doc.paragraphs),
        doc.characterCount,
        doc.pageCount,
        doc.createdAt,
      );
  },
  async ingest(participantId, condition, events) {
    const db = database();
    await db.transaction(async () => {
      const statement = db.prepare(
        "INSERT INTO events (id,participant_id,session_id,condition,type,payload,timestamp,received_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      );
      for (const event of events) {
        if (!event.studySessionId) continue;
        const session = await db
          .prepare(
            "SELECT s.id,s.started_at,s.ended_at,s.document_id,ss.task_id,ss.condition FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id JOIN study_enrollments e ON e.participant_id=s.participant_id WHERE s.id=? AND s.participant_id=? AND e.withdrawn_at IS NULL AND ss.withdrawn_at IS NULL AND e.expires_at>? AND ss.expires_at>?",
          )
          .get(event.studySessionId, participantId, Date.now(), Date.now());
        if (!session || (condition !== null && session.condition !== condition))
          continue;
        if (
          ("docId" in event.payload &&
            event.payload.docId !== session.document_id) ||
          ("taskId" in event.payload &&
            event.payload.taskId !== session.task_id)
        )
          continue;
        const at = Date.parse(event.timestamp);
        if (
          at < Date.parse(String(session.started_at)) ||
          at > Date.now() + 5000
        )
          continue;
        if (
          event.type === "study_activity" &&
          session.ended_at &&
          at > Date.parse(String(session.ended_at)) + 1000
        )
          continue;
        await statement.run(
          event.id,
          participantId,
          String(session.id),
          String(session.condition),
          event.type,
          JSON.stringify(event.payload),
          event.timestamp,
          new Date().toISOString(),
        );
      }
    });
  },
};
