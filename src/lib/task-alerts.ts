import { request } from "./api";

/** Who is told about tasks, and who is told when they do not look. For the Root User only. */

export interface AlertRole {
  key: string;
  name: string;
  is_on: boolean;
  member_count: number;
}

export interface TaskAlertSettings {
  is_enabled: boolean;
  notify_roles: AlertRole[];
  escalate_to: AlertRole[];
  escalate_after_hours: number;
  on_created: boolean;
  on_due: boolean;
  on_overdue: boolean;
  on_review: boolean;
  due_days: number;
  timezone: string;
  /** False when the server has task alerts switched off altogether. */
  is_running: boolean;
}

/** What to change; roles are given as the keys that are on. */
export type TaskAlertChange = Partial<
  Omit<TaskAlertSettings, "notify_roles" | "escalate_to" | "is_running"> & { notify_roles: string[]; escalate_to: string[] }
>;

export const getTaskAlerts = () => request<TaskAlertSettings>("GET", "/agency/task-alert-settings");
export const saveTaskAlerts = (change: TaskAlertChange) => request<TaskAlertSettings>("PUT", "/agency/task-alert-settings", change);
