/**
 * What someone may do in the chat. The same rules as the agency web app
 * (`lib/auth-context.tsx`, `lib/rbac.ts`), and the server checks each again.
 * An assignment says which project or task is in reach, a role what may be done.
 */

export interface Flags {
  is_view?: boolean;
  is_leader?: boolean;
}

/** The answer of `/agency/permission`. */
export interface Access {
  /** The workspace owner. Not to be guessed from `/auth/me`, which gives anyone with members of their own as an owner. */
  isRoot: boolean;
  roleNames?: Array<string | null>;
  permissions?: Record<string, Flags | undefined>;
  /** Null for the owner, who sees everything. */
  assignedResources?: {
    project_ids?: string[];
    task_ids?: string[];
    project_scopes?: Record<string, Flags | undefined>;
    task_scopes?: Record<string, Flags | undefined>;
  } | null;
}

export type Kind = "task" | "project";

/** Names a module goes by in the saved permissions, as the web app reads them. */
const NAMES: Record<Kind | "dashboard", string[]> = {
  dashboard: ["dashboard", "dashbaord"],
  project: ["project", "projects"],
  task: ["task", "tasks"],
};
/** Clients have a portal of their own in the web app, and no chat. */
const CLIENT_ROLE = "Client Portal";

const roleAllows = (access: Access, module: keyof typeof NAMES, flag: keyof Flags) =>
  Object.entries(access.permissions ?? {}).some(([name, flags]) => NAMES[module].includes(name.trim().toLowerCase()) && !!flags?.[flag]);

const scopeOf = (access: Access, kind: Kind, id: string) => access.assignedResources?.[`${kind}_scopes`]?.[id];
const inReach = (access: Access, kind: Kind, id: string) => !!scopeOf(access, kind, id) || !!access.assignedResources?.[`${kind}_ids`]?.includes(id);

/** Chat comes with the dashboard. Until the rights are known the chat shows, as the server guards it. */
export function mayChat(access: Access | null): boolean {
  if (!access || access.isRoot) return true;
  return !access.roleNames?.includes(CLIENT_ROLE) && roleAllows(access, "dashboard", "is_view");
}

/** Whether they may put people on this project or task. */
export function mayAssign(access: Access | null, kind: Kind, id: string): boolean {
  if (!access) return false;
  return access.isRoot || (roleAllows(access, kind, "is_leader") && inReach(access, kind, id));
}

/** Adding to a task is for the owner, or who made it. */
export const mayAddToTask = (access: Access | null, task: { id: string; created_by: string | null }, me: string) =>
  mayAssign(access, "task", task.id) && (!!access?.isRoot || task.created_by === me);

export function mayOpenProject(access: Access | null, id: string): boolean {
  if (!access) return false;
  return access.isRoot || (roleAllows(access, "project", "is_view") && inReach(access, "project", id));
}

/**
 * Whether they may remove what others wrote: in a project's chat, the owner
 * and the lead of that project, who made it or was put on it as its leader.
 * In a direct message nobody may, so there is no project to give.
 */
export function mayRemoveOthers(access: Access | null, projectId: string | null, madeByMe: boolean): boolean {
  if (!access || !projectId) return false;
  return access.isRoot || madeByMe || !!scopeOf(access, "project", projectId)?.is_leader;
}
