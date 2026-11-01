import { requirePageIdentity } from "@/lib/server/auth";
import { taskRepository } from "@/lib/server/task-repository";
import { TasksHome } from "@/components/tasks/tasks-home";
export default async function TasksPage() {
  const identity = await requirePageIdentity();
  return <TasksHome tasks={await taskRepository.list(identity.userId)} />;
}
