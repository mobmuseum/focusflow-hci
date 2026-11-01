import { requireIdentity } from "@/lib/server/auth";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError } from "@/lib/server/http";
export const runtime = "nodejs";
export async function GET() {
  try {
    return Response.json(
      await studyRepository.status(await requireIdentity()),
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
