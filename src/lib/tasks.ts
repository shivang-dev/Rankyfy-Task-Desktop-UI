import { request } from "./api";

export interface Task {
  id: string;
  name: string;
  task_status: string | null;
  priority: string | null;
  due_date: string | null;
  project_id: string | null;
  created_by: string | null;
  tagged_users?: Array<{ id: string; name: string }>;
}

/** Every task in the workspace this person may see. */
export const listMyTasks = () => request<Task[]>("GET", "/agency/list-my-tasks");

export const isDone = (task: Task) => /done|complete|closed|resolved/i.test(task.task_status ?? "");
