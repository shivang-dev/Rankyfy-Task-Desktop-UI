import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { request } from "./api";
import type { ChatPerson } from "./chat";
import type { Task } from "./tasks";
import type { Channel } from "./use-chat";

/**
 * What the chat needs to know of the workspace around it: who is in it, who
 * has which task, and what this person may hand out. Each part is read by
 * itself, as a role may see one and not another.
 */

interface Flags {
  is_view?: boolean;
  is_leader?: boolean;
}

interface Permission {
  isRoot: boolean;
  permissions?: Record<string, Flags | undefined>;
  /** Null for the owner, who sees everything. */
  assignedResources?: {
    project_ids?: string[];
    task_ids?: string[];
    project_scopes?: Record<string, Flags>;
    task_scopes?: Record<string, Flags>;
  } | null;
}

interface Member {
  id: string;
  name: string | null;
  email: string | null;
  status?: string;
}

export type AddScope = "task" | "project";

interface Workspace {
  /** Everyone this person may name: the chats' members, and the team when their role shows it. */
  roster: ChatPerson[];
  emailOf: (userId: string) => string | undefined;
  projectName: (projectId: string | null) => string | undefined;
  /** Given the task, tagged on it, its author, or on its project. */
  isOnTask: (task: Task, userId: string) => boolean;
  /** Given the task or tagged on it. */
  isAssigned: (task: Task, userId: string) => boolean;
  canOpenProject: (projectId: string) => boolean;
  canAddToProject: (projectId: string | null | undefined) => boolean;
  canAdd: (task: Task, scope: AddScope) => boolean;
  addToProject: (projectId: string, userIds: string[]) => Promise<void>;
  /** Adds someone to a task, and to its project as well where they are not on it and that is allowed. */
  addToTask: (task: Task, userId: string) => Promise<void>;
}

const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const found = useContext(WorkspaceContext);
  if (!found) throw new Error("useWorkspace outside WorkspaceProvider");
  return found;
}

const REFRESH_MS = 10 * 60_000;

export function useWorkspaceData({ me, channels, people, onChanged }: {
  me: string;
  channels: Channel[];
  people: Map<string, ChatPerson>;
  /** Someone was added somewhere: the conversations have new members. */
  onChanged: () => void;
}): Workspace {
  const [access, setAccess] = useState<Permission | null>(null);
  const [team, setTeam] = useState<Member[]>([]);
  const [given, setGiven] = useState<Map<string, Set<string>>>(new Map());
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const load = useCallback(async () => {
    await Promise.allSettled([
      request<Permission>("GET", "/agency/permission").then(setAccess),
      request<Member[]>("GET", "/agency/team-members").then((list) => setTeam(Array.isArray(list) ? list : [])),
      request<{ task_assignments?: Array<{ task_id: string | null; user_id: string | null }> }>("GET", "/agency/assignment-summary").then((all) => {
        const byTask = new Map<string, Set<string>>();
        for (const { task_id, user_id } of all.task_assignments ?? []) {
          if (!task_id || !user_id) continue;
          const on = byTask.get(task_id);
          if (on) on.add(user_id);
          else byTask.set(task_id, new Set([user_id]));
        }
        setGiven(byTask);
      }),
    ]);
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(t);
  }, [load]);

  return useMemo<Workspace>(() => {
    const projects = new Map(channels.filter((c) => c.projectId).map((c) => [c.projectId!, c]));
    const emails = new Map(team.map((m) => [m.id, m.email ?? undefined]));
    const roster = [...people.values()];
    for (const m of team) if (m.name && !people.has(m.id) && m.status !== "inactive") roster.push({ id: m.id, name: m.name });

    const onProject = (projectId: string | null, userId: string) => !!projectId && !!projects.get(projectId)?.members.some((p) => p.id === userId);
    const isAssigned = (task: Task, userId: string) => !!given.get(task.id)?.has(userId) || !!task.tagged_users?.some((p) => p.id === userId);
    const inScope = (kind: AddScope, id: string) => {
      const mine = access?.assignedResources;
      return !!mine && (!!mine[`${kind}_scopes`]?.[id] || !!mine[`${kind}_ids`]?.includes(id));
    };
    const mayAssign = (kind: AddScope, id: string) => !!access && (access.isRoot || (!!access.permissions?.[kind]?.is_leader && inScope(kind, id)));

    const join = (projectId: string, userIds: string[]) =>
      request("POST", "/agency/assign-project", {
        project_id: projectId, user_ids: userIds, team_ids: [],
        is_leader: false, is_view: true, is_create: true, is_edit: true, is_delete: true, is_approve: true,
      });
    const done = () => {
      changed.current();
      void load();
    };

    return {
      roster,
      emailOf: (id) => emails.get(id),
      projectName: (id) => (id ? projects.get(id)?.name : undefined),
      isAssigned,
      isOnTask: (task, userId) => isAssigned(task, userId) || task.created_by === userId || onProject(task.project_id, userId),
      canOpenProject: (id) => !access || access.isRoot || (!!access.permissions?.project?.is_view && inScope("project", id)),
      canAddToProject: (id) => !!id && mayAssign("project", id),
      canAdd: (task, scope) =>
        scope === "project" ? !!task.project_id && mayAssign("project", task.project_id) : mayAssign("task", task.id) && (!!access?.isRoot || task.created_by === me),
      addToProject: async (projectId, userIds) => {
        await join(projectId, userIds);
        done();
      },
      addToTask: async (task, userId) => {
        await request("POST", "/agency/assign-task", { task_id: task.id, user_id: userId });
        // Being given a task already lets them into its chat; the project itself only opens once they are on it.
        if (task.project_id && !onProject(task.project_id, userId) && mayAssign("project", task.project_id)) await join(task.project_id, [userId]).catch(() => {});
        done();
      },
    };
  }, [access, team, given, channels, people, me, load]);
}

export function WorkspaceProvider({ value, children }: { value: Workspace; children: ReactNode }) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
