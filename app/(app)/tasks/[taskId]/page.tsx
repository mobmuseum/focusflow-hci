import { notFound } from "next/navigation";
import { requirePageIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { TaskWorkspace } from "@/components/tasks/task-workspace";
export default async function TaskPage({
  params,
}: {
  params: Promise<{ taskId: string }>;
}) {
  const identity = await requirePageIdentity();
  const task = await taskRepository.get(identity.userId, (await params).taskId);
  if (!task) notFound();
  return <TaskWorkspace initialTask={task} />;
}
