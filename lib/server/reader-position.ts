import "server-only";
import { database } from "@/lib/server/db";
export function getReaderPosition(userId: string, docId: string) {
  return Number(
    database()
      .prepare(
        "SELECT paragraph_index FROM reader_positions WHERE user_id = ? AND document_id = ?",
      )
      .get(userId, docId)?.paragraph_index ?? 0,
  );
}
export function saveReaderPosition(
  userId: string,
  docId: string,
  index: number,
) {
  database()
    .prepare(
      "INSERT INTO reader_positions (user_id,document_id,paragraph_index) VALUES (?,?,?) ON CONFLICT(user_id,document_id) DO UPDATE SET paragraph_index = excluded.paragraph_index",
    )
    .run(userId, docId, index);
}
