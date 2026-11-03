import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createDocument } from "@/lib/documents";
import { recoveryExcerpt } from "@/lib/recovery";
import { migrateDatabase } from "@/lib/server/migrations";
it("ends a sentence recap at the exact anchor and bounds large preceding excerpts", () => {
  const document = createDocument({
    text: "First idea. More context.\n\nCurrent sentence. This is unread.\n\nFuture paragraph.",
    title: "Reading",
    format: "paste",
    pageCount: 1,
  });
  const anchor = {
    docId: document.id,
    paragraphIndex: 1,
    sentenceIndex: 0,
    granularity: "sentence" as const,
  };
  const excerpt = recoveryExcerpt(document, anchor)!;
  expect(excerpt.content).toContain("First idea.");
  expect(excerpt.content).toContain("Current sentence.");
  expect(excerpt.content).not.toContain("unread");
  expect(excerpt.content).not.toContain("Future");
  expect(
    recoveryExcerpt(document, { ...anchor, granularity: "paragraph" })!.content,
  ).toContain("This is unread.");
  expect(recoveryExcerpt(document, anchor, 10)!.content).toHaveLength(10);
  expect(
    recoveryExcerpt(document, { ...anchor, sentenceIndex: 999 }),
  ).toBeNull();
  expect(
    recoveryExcerpt(document, { ...anchor, docId: randomUUID() }),
  ).toBeNull();
});
it("migrates existing summary records additively and repeatedly", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE summaries(id TEXT, user_id TEXT, document_id TEXT, position INTEGER, content TEXT, created_at TEXT); INSERT INTO summaries VALUES ('kept','owner','doc',2,'existing','date'); PRAGMA user_version=2;",
    );
    migrateDatabase(db);
    migrateDatabase(db);
    expect(
      db.prepare("SELECT * FROM summaries WHERE id='kept'").get(),
    ).toMatchObject({
      content: "existing",
      position: 2,
      input_hash: null,
      expires_at: null,
    });
    expect(db.prepare("PRAGMA user_version").get()!.user_version).toBe(4);
  } finally {
    db.close();
  }
});
