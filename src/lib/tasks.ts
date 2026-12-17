import { request } from "./api";

export interface Task {
  id: string;
  name: string;
  description?: string | null;
  details?: unknown;
  task_status: string | null;
  remark?: string | null;
  priority: string | null;
  task_type?: string | null;
  start_date?: string | null;
  due_date: string | null;
  estimated_hours?: number | null;
  actual_hours?: number | null;
  progress?: number | null;
  tags?: unknown;
  attachments?: unknown;
  parent_id?: string | null;
  completed_at?: string | null;
  project_id: string | null;
  created_by: string | null;
  created_at?: string;
  updated_at?: string;
  tagged_users?: Array<{ id: string; name: string; email?: string }>;
}

/** Every task in the workspace this person may see. */
export const listMyTasks = () => request<Task[]>("GET", "/agency/list-my-tasks");

/** Saved data that the server keeps as tasks: daily reports, settings, plans, calendar events. */
const RECORDS = new Set([
  "dsr_entry", "project_plan", "outreach_source", "link_sheet", "calendar_event", "monitoring_check",
  "weekly_review", "team_note", "team_reminder", "workspace_settings", "action_plan", "client_log",
]);

/** Work someone does: not a saved record, nor a client's request that nobody accepted yet. */
export const isWork = (task: Task) =>
  !RECORDS.has(task.task_type ?? "") && !tagList(task.tags).some((t) => t === "client_request:pending" || t === "client_request:rejected");

/** "[Search Console] Sitemap is low" is "Sitemap is low", found by Search Console. */
export function splitSource(name: string): { source: string | null; title: string } {
  const m = /^\[([^\]]{1,40})\]\s*(.+)$/.exec(name);
  return m ? { source: m[1].trim(), title: m[2] } : { source: null, title: name };
}

export const isDone = (task: Task) => /done|complete|closed|resolved/i.test(task.task_status ?? "");

const STATUS: Array<[RegExp, string, string]> = [
  [/done|complete|closed|resolved/i, "Done", "bg-[#16a34a]"],
  [/progress|doing|review/i, "In progress", "bg-brand-600"],
  [/block|hold/i, "Blocked", "bg-[#dc2626]"],
];

/** A readable status and the colour of its dot. */
export function taskStatus(task: Task): [string, string] {
  for (const [re, label, dot] of STATUS) if (re.test(task.task_status ?? "")) return [label, dot];
  return [task.task_status ? sentence(task.task_status) : "To do", "bg-ink-300"];
}

/** `in_progress` or `HIGH` as `In progress`, `High`. */
export function sentence(text: string): string {
  const words = text.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Tags as plain strings, whatever shape the server stored them in. */
export function tagList(tags: unknown): string[] {
  if (Array.isArray(tags)) return tags.map((t) => (typeof t === "string" ? t : (t as { name?: string })?.name ?? "")).filter(Boolean);
  if (typeof tags === "string") return tags.split(",").map((t) => t.trim()).filter(Boolean);
  return [];
}

/* ── what is kept beside a task ── */

export interface TaskAssignment {
  id: string;
  user_id: string | null;
  team_id: string | null;
  is_leader?: boolean;
}

export interface TaskComment {
  id: string;
  user_id: string | null;
  comment: string;
  created_at: string;
  updated_at?: string;
  deleted_at?: string | null;
  user?: { id: string; full_name?: string | null; email?: string | null } | null;
}

export interface TaskActivity {
  id: string;
  actor_id: string | null;
  action: string | null;
  entity_type: string | null;
  field_name: string | null;
  old_value: unknown;
  new_value: unknown;
  created_at: string;
}

export const listAssignments = (taskId: string) => request<TaskAssignment[]>("GET", `/agency/list-task-assignments/${taskId}`);

export const listComments = (taskId: string) =>
  request<TaskComment[]>("GET", `/agency/task-comments/task/${taskId}?page_size=100&order=asc`);

export const addComment = (taskId: string, comment: string) => request<TaskComment>("POST", "/agency/task-comments", { task_id: taskId, comment });

export const listActivity = (taskId: string) => request<TaskActivity[]>("GET", `/agency/task-activity-log/${taskId}?limit=50`);

export interface Attachment {
  name: string;
  url: string | null;
}

/** Attachments as name and link, whatever shape they were saved in. */
export function attachmentList(value: unknown): Attachment[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((a) => {
      if (typeof a === "string") return { name: a.split("/").pop() || a, url: /^https?:/.test(a) ? a : null };
      const o = (a ?? {}) as Record<string, unknown>;
      const url = [o.url, o.file_url, o.link, o.path].find((v) => typeof v === "string" && /^https?:/.test(v)) as string | undefined;
      const name = [o.name, o.file_name, o.filename, o.title].find((v) => typeof v === "string") as string | undefined;
      return { name: name ?? url?.split("/").pop() ?? "Attachment", url: url ?? null };
    })
    .filter((a) => a.name);
}
