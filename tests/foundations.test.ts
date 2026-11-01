import { describe, it, expect } from "vitest";
import { conditionPolicy } from "@/lib/condition";
import { telemetryEventSchema } from "@/lib/telemetry-schema";
import { createUser, hashPassword, verifyPassword } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { takeRateLimit } from "@/lib/server/rate-limit";
import { randomUUID } from "node:crypto";

describe("study boundaries", () => {
  it("disables every scaffold for baseline", () => {
    expect(
      Object.values(conditionPolicy("baseline")).every((enabled) => !enabled),
    ).toBe(true);
    expect(Object.values(conditionPolicy("focusflow")).every(Boolean)).toBe(
      true,
    );
  });
  it("rejects content or unknown telemetry fields", () => {
    const event = {
      id: randomUUID(),
      type: "document_opened",
      timestamp: new Date().toISOString(),
      payload: { docId: randomUUID() },
    };
    expect(telemetryEventSchema.safeParse(event).success).toBe(true);
    expect(
      telemetryEventSchema.safeParse({
        ...event,
        payload: { ...event.payload, text: "private document" },
      }).success,
    ).toBe(false);
    expect(
      telemetryEventSchema.safeParse({ ...event, type: "document_text" })
        .success,
    ).toBe(false);
  });
});
describe("local persistence and authentication", () => {
  it("salts passwords and rejects incorrect passwords", async () => {
    const one = await hashPassword("a long passphrase");
    const two = await hashPassword("a long passphrase");
    expect(one).not.toBe(two);
    expect(await verifyPassword("a long passphrase", one)).toBe(true);
    expect(await verifyPassword("wrong", one)).toBe(false);
  });
  it("enforces document ownership in the repository", async () => {
    const owner = await createUser("Owner", null, null);
    const other = await createUser("Other", null, null);
    const id = randomUUID();
    await repository.saveDocument(owner, {
      id,
      title: "Private",
      format: "paste",
      paragraphs: [],
      characterCount: 0,
      pageCount: 1,
      createdAt: new Date().toISOString(),
    });
    expect((await repository.document(owner, id))?.title).toBe("Private");
    expect(await repository.document(other, id)).toBeNull();
    expect(await repository.listDocuments(other)).toEqual([]);
  });
  it("limits requests and resets the window", async () => {
    const key = randomUUID();
    expect((await takeRateLimit("test", key, 2, 1000, 1000)).allowed).toBe(
      true,
    );
    expect((await takeRateLimit("test", key, 2, 1000, 1001)).allowed).toBe(
      true,
    );
    expect((await takeRateLimit("test", key, 2, 1000, 1002)).allowed).toBe(
      false,
    );
    expect((await takeRateLimit("test", key, 2, 1000, 2001)).allowed).toBe(
      true,
    );
  });
});
