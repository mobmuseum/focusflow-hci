import "server-only";
import { randomUUID } from "node:crypto";
import {
  adaptivePreferencesSchema,
  checkinSchema,
  type AdaptivePreferences,
  type CheckinScores,
} from "@/lib/adaptive-engine";
import type { Identity } from "@/lib/models";
import { database } from "@/lib/server/db";

export interface AdaptiveRepository {
  preferences(userId: string): Promise<AdaptivePreferences>;
  savePreferences(
    userId: string,
    preferences: AdaptivePreferences,
  ): Promise<void>;
  checkin(identity: Identity, scores: CheckinScores): Promise<string>;
}
export const adaptiveRepository: AdaptiveRepository = {
  async preferences(userId) {
    const row = await database()
      .prepare("SELECT preferences FROM adaptive_preferences WHERE user_id=?")
      .get(userId);
    return adaptivePreferencesSchema.parse(
      row ? JSON.parse(String(row.preferences)) : {},
    );
  },
  async savePreferences(userId, preferences) {
    await database()
      .prepare(
        "INSERT INTO adaptive_preferences(user_id,preferences) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET preferences=excluded.preferences",
      )
      .run(
        userId,
        JSON.stringify(adaptivePreferencesSchema.parse(preferences)),
      );
  },
  async checkin(identity, input) {
    const scores = checkinSchema.parse(input);
    const db = database();
    return await db.transaction(async () => {
      let session = await db
        .prepare(
          "SELECT id FROM sessions WHERE participant_id=? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
        )
        .get(identity.participant.id);
      if (!session) {
        session = { id: randomUUID() };
        await db
          .prepare(
            "INSERT INTO sessions(id,participant_id,started_at) VALUES (?,?,?)",
          )
          .run(
            String(session.id),
            identity.participant.id,
            new Date().toISOString(),
          );
      }
      const id = randomUUID();
      await db
        .prepare(
          "INSERT INTO checkins(id,session_id,mental_demand,effort,frustration,fatigue,created_at) VALUES (?,?,?,?,?,?,?)",
        )
        .run(
          id,
          String(session.id),
          scores.mentalDemand ?? null,
          scores.effort ?? null,
          scores.frustration ?? null,
          scores.fatigue ?? null,
          new Date().toISOString(),
        );
      return id;
    });
  },
};
