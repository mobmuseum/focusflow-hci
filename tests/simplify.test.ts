import { expect, it } from "vitest";
import { verifiedExcerpt, simplifyInputSchema } from "@/lib/simplify";
import { segmentDocument } from "@/lib/documents";
import {
  simplifyHash,
  cacheSimplification,
  cachedSimplification,
} from "@/lib/server/simplify-cache";
import { createUser } from "@/lib/server/auth";
it("verifies selections against the document and derives context", () => {
  const paragraphs = segmentDocument(
    "Some context.\n\nA complex passage. More context.",
  );
  expect(
    verifiedExcerpt(paragraphs, "A  complex\npassage.")?.context,
  ).toContain("Some context.");
  expect(verifiedExcerpt(paragraphs, "An unrelated document")).toBeNull();
  expect(
    simplifyInputSchema.safeParse({ docId: "bad", selection: "text" }).success,
  ).toBe(false);
});
it("isolates caches by user and varies hashes with context and model", async () => {
  const owner = await createUser("Cache owner", null, null);
  const other = await createUser("Other", null, null);
  const hash = simplifyHash("text", "context", "model");
  expect(hash).not.toBe(simplifyHash("text", "different", "model"));
  expect(hash).not.toBe(simplifyHash("text", "context", "another-model"));
  await cacheSimplification(owner, hash, "A plain response.");
  expect(await cachedSimplification(owner, hash)).toBe("A plain response.");
  expect(await cachedSimplification(other, hash)).toBeNull();
});
