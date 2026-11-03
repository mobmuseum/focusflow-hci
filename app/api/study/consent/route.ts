import { consentInputSchema } from "@/lib/study";
import { requireIdentity } from "@/lib/server/auth";
import { studyRepository } from "@/lib/server/study-repository";
import { apiError, assertSameOrigin, readJson } from "@/lib/server/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = consentInputSchema.parse(await readJson(request, 1024));
    await studyRepository.consent(identity, input.version, input.action);
    return Response.json(await studyRepository.status(identity));
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireIdentity();
    const input = await readJson(request, 1024);
    if (
      !input ||
      typeof input !== "object" ||
      !("confirm" in input) ||
      input.confirm !== "withdraw"
    )
      return Response.json(
        { error: "Confirm withdrawal before continuing." },
        { status: 400 },
      );
    await studyRepository.withdraw(identity);
    return Response.json(await studyRepository.status(identity));
  } catch (error) {
    return apiError(error);
  }
}
