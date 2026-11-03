import "server-only";
import {
  matchesStudyWorkspace,
  workspaceFromPath,
  type Condition,
  type Workspace,
} from "@/lib/condition";
import type { Identity } from "@/lib/models";
import { database } from "@/lib/server/db";

export function requestWorkspace(request?: Request): Workspace | undefined {
  const path = request?.headers.get("X-FocusFlow-Workspace");
  return path?.startsWith("/") ? workspaceFromPath(path) : undefined;
}
/** Resolve the frozen session assignment, never an account-wide study switch. */
export async function workspaceAccess(
  identity: Identity,
  workspace?: Workspace,
) {
  const now = Date.now();
  const row = await database()
    .prepare(
      'SELECT e.withdrawn_at,e.expires_at,ss.session_id,ss.condition,s.document_id "docId",ss.task_id "taskId" FROM study_enrollments e LEFT JOIN study_sessions ss ON ss.session_id IN (SELECT id FROM sessions WHERE participant_id=e.participant_id AND ended_at IS NULL) AND ss.status=\'active\' AND ss.withdrawn_at IS NULL AND ss.expires_at>? LEFT JOIN sessions s ON s.id=ss.session_id WHERE e.participant_id=? LIMIT 1',
    )
    .get(now, identity.participant.id);
  // Preserve the explicit, unenrolled local testing override. Enrolled accounts use FocusFlow personally.
  const personal = row ? "focusflow" : identity.participant.condition;
  const inStudy =
    !!row?.session_id &&
    !row.withdrawn_at &&
    Number(row.expires_at) > now &&
    matchesStudyWorkspace(
      {
        docId: row.docId ? String(row.docId) : null,
        taskId: row.taskId ? String(row.taskId) : null,
      },
      workspace,
    );
  return {
    condition: (inStudy ? row!.condition : personal) as Condition,
    studySessionId: inStudy ? String(row!.session_id) : null,
  };
}
