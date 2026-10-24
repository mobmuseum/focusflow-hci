import "server-only";
import type { Condition } from "@/lib/condition";
import type { DocumentSummary, Identity, ReadingDocument } from "@/lib/models";
import { settingsSchema, type ReaderSettings } from "@/lib/settings";
import type { TelemetryEvent } from "@/lib/telemetry-schema";
import { database } from "@/lib/server/db";

export interface Repository {
  identity(userId: string): Identity | null;
  settings(userId: string): ReaderSettings;
  saveSettings(userId: string, settings: ReaderSettings): void;
  listDocuments(userId: string): DocumentSummary[];
  document(userId: string, id: string): ReadingDocument | null;
  saveDocument(userId: string, document: ReadingDocument): void;
  ingest(
    participantId: string,
    condition: Condition,
    events: TelemetryEvent[],
  ): void;
}

export const repository: Repository = {
  identity(userId) {
    const row = database()
      .prepare(
        "SELECT u.id userId, u.display_name displayName, p.id participantId, p.condition, EXISTS(SELECT 1 FROM study_roles r WHERE r.user_id=u.id) researcher FROM users u JOIN participants p ON p.user_id = u.id WHERE u.id = ?",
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
  settings(userId) {
    const row = database()
      .prepare("SELECT settings FROM users WHERE id = ?")
      .get(userId);
    return settingsSchema.parse(row ? JSON.parse(String(row.settings)) : {});
  },
  saveSettings(userId, settings) {
    database()
      .prepare("UPDATE users SET settings = ? WHERE id = ?")
      .run(JSON.stringify(settingsSchema.parse(settings)), userId);
  },
  listDocuments(userId) {
    return database()
      .prepare(
        "SELECT id, title, format, character_count characterCount, page_count pageCount, created_at createdAt FROM documents WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId)
      .map((row) => ({ ...row })) as unknown as DocumentSummary[];
  },
  document(userId, id) {
    const row = database()
      .prepare(
        "SELECT id, title, format, paragraphs, character_count characterCount, page_count pageCount, created_at createdAt FROM documents WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);
    return row
      ? ({
          ...row,
          paragraphs: JSON.parse(String(row.paragraphs)),
        } as unknown as ReadingDocument)
      : null;
  },
  saveDocument(userId, doc) {
    database()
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
  ingest(participantId, condition, events) {
    const db = database();
    db.exec("BEGIN IMMEDIATE");
    try {
      const statement = db.prepare(
        "INSERT OR IGNORE INTO events (id,participant_id,session_id,condition,type,payload,timestamp,received_at) VALUES (?,?,?,?,?,?,?,?)",
      );
      for (const event of events) {
        if (!event.studySessionId) continue;
        const session = db
          .prepare(
            "SELECT s.id,s.started_at,s.ended_at,ss.condition FROM sessions s JOIN study_sessions ss ON ss.session_id=s.id JOIN study_enrollments e ON e.participant_id=s.participant_id WHERE s.id=? AND s.participant_id=? AND e.withdrawn_at IS NULL AND e.expires_at>? AND ss.expires_at>?",
          )
          .get(event.studySessionId, participantId, Date.now(), Date.now());
        if (!session || session.condition !== condition) continue;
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
        statement.run(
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
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};
