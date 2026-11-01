import { z } from "zod";
import { requireResearcher } from "@/lib/server/study-access";
import { studyAudit } from "@/lib/server/study-repository";
import {
  eventExport,
  responseExport,
  sessionExport,
} from "@/lib/server/study-reporting";
import { apiError } from "@/lib/server/http";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const identity = await requireResearcher();
    const kind = z
      .enum(["sessions", "events", "responses"])
      .parse(new URL(request.url).searchParams.get("kind") ?? "sessions");
    const csv =
      kind === "events"
        ? await eventExport()
        : kind === "responses"
          ? await responseExport()
          : await sessionExport();
    await studyAudit(identity.userId, `export_${kind}`);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="focusflow-${kind}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
