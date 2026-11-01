import "server-only";
import { requireIdentity } from "@/lib/server/auth";
import { database } from "@/lib/server/db";
import { HttpError } from "@/lib/server/http";
export async function isResearcher(userId: string) {
  return !!(await database()
    .prepare("SELECT user_id FROM study_roles WHERE user_id=?")
    .get(userId));
}
export async function requireResearcher() {
  const identity = await requireIdentity();
  if (!(await isResearcher(identity.userId)))
    throw new HttpError(403, "Researcher access is required.");
  return identity;
}
