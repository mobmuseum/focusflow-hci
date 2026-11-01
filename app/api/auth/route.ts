import { z } from "zod";
import { createHash } from "node:crypto";
import {
  createUser,
  endSession,
  getIdentity,
  hashPassword,
  startSession,
  verifyPassword,
} from "@/lib/server/auth";
import {
  assertSameOrigin,
  readJson,
  apiError,
  HttpError,
} from "@/lib/server/http";
import { database } from "@/lib/server/db";
import { takeRateLimit } from "@/lib/server/rate-limit";
import { studyRepository } from "@/lib/server/study-repository";
export const runtime = "nodejs";
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("guest") }).strict(),
  z
    .object({
      action: z.literal("register"),
      displayName: z.string().trim().min(1).max(60),
      email: z
        .string()
        .email()
        .max(254)
        .transform((v) => v.toLowerCase()),
      password: z.string().min(10).max(128),
    })
    .strict(),
  z
    .object({
      action: z.literal("login"),
      email: z
        .string()
        .email()
        .max(254)
        .transform((v) => v.toLowerCase()),
      password: z.string().min(1).max(128),
    })
    .strict(),
]);
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = inputSchema.parse(await readJson(request, 4096));
    const key = createHash("sha256")
      .update(input.action === "guest" ? "local-guest" : input.email)
      .digest("hex");
    if (!(await takeRateLimit("auth", key, 20, 15 * 60000)).allowed)
      throw new HttpError(
        429,
        "Please wait a few minutes before trying again.",
      );
    let userId: string;
    if (input.action === "guest")
      userId = await createUser("Reader", null, null);
    else if (input.action === "register") {
      if (
        await database()
          .prepare("SELECT id FROM users WHERE email = ?")
          .get(input.email)
      )
        throw new HttpError(
          400,
          "Could not create this account. Try signing in instead.",
        );
      userId = await createUser(
        input.displayName,
        input.email,
        await hashPassword(input.password),
      );
    } else {
      const row = await database()
        .prepare("SELECT id,password_hash FROM users WHERE email = ?")
        .get(input.email);
      // Perform the same expensive derivation for unknown accounts.
      const fallback = "00000000000000000000000000000000:" + "00".repeat(64);
      const valid = await verifyPassword(
        input.password,
        row ? String(row.password_hash) : fallback,
      );
      if (!row || !valid)
        throw new HttpError(401, "Email or password did not match.");
      userId = String(row.id);
    }
    await startSession(userId);
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await getIdentity();
    if (identity) {
      const session = await studyRepository.current(identity.participant.id);
      if (session?.status === "active")
        await studyRepository.abandon(identity, session.id);
    }
    await endSession();
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
