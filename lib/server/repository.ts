import "server-only";
import { randomUUID } from "node:crypto";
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
        "SELECT u.id userId, u.display_name displayName, p.id participantId, p.condition FROM users u JOIN participants p ON p.user_id = u.id WHERE u.id = ?",
      )
      .get(userId);
    return row
      ? {
          userId: String(row.userId),
          displayName: String(row.displayName),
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
      .all(userId) as unknown as DocumentSummary[];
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
      let session = db
        .prepare(
          "SELECT id FROM sessions WHERE participant_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
        )
        .get(participantId);
      // Each condition change closes the old session, preserving assignment in exports.
      if (!session) {
        session = { id: randomUUID() };
        db.prepare(
          "INSERT INTO sessions (id,participant_id,started_at) VALUES (?,?,?)",
        ).run(String(session.id), participantId, new Date().toISOString());
      }
      const statement = db.prepare(
        "INSERT OR IGNORE INTO events (id,participant_id,session_id,condition,type,payload,timestamp,received_at) VALUES (?,?,?,?,?,?,?,?)",
      );
      for (const event of events)
        statement.run(
          event.id,
          participantId,
          String(session.id),
          condition,
          event.type,
          JSON.stringify(event.payload),
          event.timestamp,
          new Date().toISOString(),
        );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};
