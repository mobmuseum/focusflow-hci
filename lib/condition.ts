import { z } from "zod";
import type { StudyStatus } from "@/lib/study";

export const conditionSchema = z.enum(["focusflow", "baseline"]);
export type Condition = z.infer<typeof conditionSchema>;

export type Workspace =
  { kind: "document" | "task"; id: string } | { kind: "personal" };
export function workspaceFromPath(path: string): Workspace {
  const document = /^\/read\/([^/]+)\/?$/.exec(path);
  if (document) return { kind: "document", id: document[1]! };
  const task = /^\/tasks\/([^/]+)\/?$/.exec(path);
  if (task && task[1] !== "new") return { kind: "task", id: task[1]! };
  return { kind: "personal" };
}
export function matchesStudyWorkspace(
  session: { docId: string | null; taskId: string | null },
  workspace?: Workspace,
) {
  if (!workspace) return true; // Requests without a workspace use the active study restriction.
  return workspace.kind === "document"
    ? workspace.id === session.docId
    : workspace.kind === "task" && workspace.id === session.taskId;
}
export function workspaceCondition(
  status: Pick<StudyStatus, "session" | "enrollment">,
  workspace: Workspace,
  personalCondition: Condition = "focusflow",
  now = Date.now(),
): Condition {
  return status.enrollment &&
    !status.enrollment.withdrawnAt &&
    status.enrollment.expiresAt > now &&
    status.session?.status === "active" &&
    !status.session.endedAt &&
    matchesStudyWorkspace(status.session, workspace)
    ? status.session.condition
    : personalCondition;
}
/** Metadata only; document text and titles never belong in request context. */
export function workspaceHeaders(): Record<string, string> {
  return typeof window === "undefined"
    ? {}
    : { "X-FocusFlow-Workspace": window.location.pathname };
}

/** The only place that translates a workspace condition into feature access. */
export function conditionPolicy(condition: Condition) {
  const enabled = condition === "focusflow";
  return {
    typography: enabled,
    bionic: enabled,
    lineFocus: enabled,
    simplify: enabled,
    decompose: enabled,
    momentum: enabled,
    timer: enabled,
    focusMode: enabled,
    checkins: enabled,
    adaptive: enabled,
    breaks: enabled,
    recovery: enabled,
  } as const;
}

export function initialCondition(
  value = process.env.DEFAULT_CONDITION,
): Condition {
  return conditionSchema.safeParse(value).data ?? "focusflow";
}
