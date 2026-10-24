import { describe, it, expect } from "vitest";
import { conditionPolicy } from "@/lib/condition";
import { telemetryEventSchema } from "@/lib/telemetry-schema";
import { createUser, hashPassword, verifyPassword } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { takeRateLimit } from "@/lib/server/rate-limit";
import { randomUUID } from "node:crypto";

describe("study boundaries", () => {
  it("disables every scaffold for baseline", () => {
    expect(Object.values(conditionPolicy("baseline"))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(Object.values(conditionPolicy("focusflow"))).toEqual([
      true,
      true,
      true,
      true,
    ]);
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
  it("enforces document ownership in the repository", () => {
    const owner = createUser("Owner", null, null);
    const other = createUser("Other", null, null);
    const id = randomUUID();
    repository.saveDocument(owner, {
      id,
      title: "Private",
      format: "paste",
      paragraphs: [],
      characterCount: 0,
      pageCount: 1,
      createdAt: new Date().toISOString(),
    });
    expect(repository.document(owner, id)?.title).toBe("Private");
    expect(repository.document(other, id)).toBeNull();
    expect(repository.listDocuments(other)).toEqual([]);
  });
  it("limits requests and resets the window", () => {
    const key = randomUUID();
    expect(takeRateLimit("test", key, 2, 1000, 1000).allowed).toBe(true);
    expect(takeRateLimit("test", key, 2, 1000, 1001).allowed).toBe(true);
    expect(takeRateLimit("test", key, 2, 1000, 1002).allowed).toBe(false);
    expect(takeRateLimit("test", key, 2, 1000, 2001).allowed).toBe(true);
  });
});
