import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink, FileText, ListChecks, Loader2, MessageSquarePlus, Send } from "lucide-react";

import type { ChatPerson } from "../lib/chat";
import { SHORT, cn, dayLabel, localDay, time } from "../lib/format";
import {
  addComment,
  attachmentList,
  isDone,
  listActivity,
  listAssignments,
  listComments,
  sentence,
  tagList,
  taskStatus,
  type Task,
  type TaskActivity,
  type TaskAssignment,
  type TaskComment,
} from "../lib/tasks";
import { RichBody, WEB_APP } from "./MessageList";
import { Avatar, IconButton, PaneHeader, openExternal, useToast } from "./ui";

/** Text that may have been saved as HTML, as plain text. */
function plain(text: string): string {
  if (!/<[a-z][\s\S]*>/i.test(text)) return text;
  const doc = new DOMParser().parseFromString(text.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

/** A value from `details` or the activity log, short and readable. */
function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  // Codes like in_progress read as In progress; free text stays as written.
  if (typeof value === "string") return /^[a-z]+(_[a-z]+)+$|^[a-z]+$/.test(value) ? sentence(value) : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(show).join(", ");
  const text = JSON.stringify(value);
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}

/** Every field of `details`, nested objects flattened one level. */
function detailRows(details: unknown): Array<[string, string]> {
  if (!details || typeof details !== "object" || Array.isArray(details)) return [];
  const rows: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(details as Record<string, unknown>)) {
    if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) if (v2 !== null && v2 !== "") rows.push([`${sentence(k)} · ${sentence(k2)}`, show(v2)]);
    } else {
      rows.push([sentence(k), show(v)]);
    }
  }
  return rows;
}

const date = (iso?: string | null) => (iso ? SHORT.format(new Date(iso)) : null);
const when = (iso: string) => `${dayLabel(new Date(iso))}, ${time(iso)}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_1fr] items-baseline gap-3 py-1.5">
      <dt className="text-[13px] text-ink-500">{label}</dt>
      <dd className="min-w-0 break-words text-[13.5px] text-ink-900">{children}</dd>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center justify-between text-[13px] font-medium text-ink-500">
        {title}
        {count !== undefined && <span className="font-mono text-[12px] tabular-nums text-ink-300">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

type Tab = "details" | "comments" | "activity";

export function TaskPane({ task, allTasks, people, projectName, onBack, onClose, onShare, onOpenTask, className }: {
  task: Task;
  /** Every task loaded, for subtasks and the parent. */
  allTasks: Task[];
  people: Map<string, ChatPerson>;
  projectName?: string | null;
  /** Back to the list the task was opened from, if any. */
  onBack?: () => void;
  onClose: () => void;
  /** Puts the task in the message box, to send it to the conversation. */
  onShare?: (task: Task) => void;
  onOpenTask: (task: Task) => void;
  className: string;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("details");
  const [assignments, setAssignments] = useState<TaskAssignment[] | null>(null);
  const [comments, setComments] = useState<TaskComment[] | null>(null);
  const [activity, setActivity] = useState<TaskActivity[] | null>(null);
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);

  // What the task list does not carry, loaded for this task.
  useEffect(() => {
    let alive = true;
    setTab("details");
    setAssignments(null);
    setComments(null);
    setActivity(null);
    listAssignments(task.id).then((r) => alive && setAssignments(r)).catch(() => alive && setAssignments([]));
    listComments(task.id).then((r) => alive && setComments(r.filter((c) => !c.deleted_at))).catch(() => alive && setComments([]));
    listActivity(task.id).then((r) => alive && setActivity(r)).catch(() => alive && setActivity([]));
    return () => {
      alive = false;
    };
  }, [task.id]);

  const name = useCallback((id: string | null | undefined, fallback = "Someone") => (id ? (people.get(id)?.name ?? fallback) : fallback), [people]);

  const post = async () => {
    const text = draft.trim();
    if (!text || posting) return;
    setPosting(true);
    try {
      const c = await addComment(task.id, text);
      setComments((now) => [...(now ?? []), c]);
      setDraft("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "The comment could not be added");
    } finally {
      setPosting(false);
    }
  };

  const [label, dot] = taskStatus(task);
  const due = task.due_date ? new Date(task.due_date) : null;
  const late = !!due && !isDone(task) && localDay(due) < localDay(new Date());
  const progress = typeof task.progress === "number" ? Math.max(0, Math.min(100, task.progress)) : null;
  const tags = tagList(task.tags);
  const description = task.description ? plain(task.description) : "";
  const remark = task.remark ? plain(task.remark) : "";
  const extra = detailRows(task.details);
  const files = attachmentList(task.attachments);
  const parent = task.parent_id ? allTasks.find((t) => t.id === task.parent_id) : undefined;
  const subtasks = allTasks.filter((t) => t.parent_id === task.id);
  const doneSubtasks = subtasks.filter(isDone).length;
  const hours = [task.actual_hours, task.estimated_hours].some((h) => typeof h === "number" && h > 0);

  // Assigned people: real assignments first, then anyone tagged on the task.
  const assignedIds = new Set<string>();
  const assigned: Array<{ id: string; name: string; lead?: boolean }> = [];
  for (const a of assignments ?? []) {
    if (a.user_id && !assignedIds.has(a.user_id)) {
      assignedIds.add(a.user_id);
      assigned.push({ id: a.user_id, name: name(a.user_id, "Team member"), lead: a.is_leader });
    }
  }
  const teams = (assignments ?? []).filter((a) => a.team_id && !a.user_id).length;
  for (const p of task.tagged_users ?? []) if (!assignedIds.has(p.id)) assigned.push({ id: p.id, name: p.name });

  return (
    <aside className={className} aria-label="Task details">
      <PaneHeader
        icon={
          onBack ? (
            <IconButton label="Back" onClick={onBack} className="-ml-2">
              <ArrowLeft className="size-4" strokeWidth={1.75} />
            </IconButton>
          ) : (
            <ListChecks className="size-4 text-ink-500" strokeWidth={1.75} />
          )
        }
        title={projectName ? `Task · ${projectName}` : "Task"}
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pt-4">
          {parent && (
            <button type="button" onClick={() => onOpenTask(parent)} className="mb-2 block max-w-full truncate text-[12.5px] text-ink-500 transition-colors hover:text-ink-900">
              Subtask of {parent.name}
            </button>
          )}
          <h2 className={cn("break-words text-[16px] font-semibold leading-6 text-ink-900", isDone(task) && "text-ink-500 line-through decoration-ink-300")}>{task.name}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-line px-2 text-[12.5px] text-ink-800">
              <span className={cn("size-1.5 rounded-full", dot)} />
              {label}
            </span>
            {task.priority && <span className="inline-flex h-6 items-center rounded-md border border-line px-2 text-[12.5px] text-ink-800">{sentence(task.priority)} priority</span>}
            {task.task_type && <span className="inline-flex h-6 items-center rounded-md border border-line px-2 text-[12.5px] text-ink-500">{sentence(task.task_type)}</span>}
          </div>
        </div>

        <div role="tablist" aria-label="Task sections" className="sticky top-0 z-[1] mt-4 flex gap-1 border-b border-line bg-surface px-3">
          {(
            [
              ["details", "Details", undefined],
              ["comments", "Comments", comments?.length],
              ["activity", "Activity", activity?.length],
            ] as Array<[Tab, string, number | undefined]>
          ).map(([key, text, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-2 text-[13.5px] transition-colors",
                tab === key ? "border-ink-900 font-medium text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900",
              )}
            >
              {text}
              {!!count && <span className="font-mono text-[12px] tabular-nums text-ink-300">{count}</span>}
            </button>
          ))}
        </div>

        <div className="px-4 pb-6 pt-2">
          {tab === "details" && (
            <>
              {progress !== null && (
                <div className="mt-3">
                  <div className="mb-1.5 flex justify-between text-[12.5px] text-ink-500">
                    <span>Progress</span>
                    <span className="font-mono tabular-nums text-ink-800">{progress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              )}

              <dl className="mt-3">
                <Field label="Due">
                  {due ? (
                    <span className={cn("font-mono tabular-nums", late && "text-[#dc2626] dark:text-[#ff8a80]")}>
                      {late ? "Overdue · " : ""}
                      {SHORT.format(due)}
                    </span>
                  ) : (
                    <span className="text-ink-500">No due date</span>
                  )}
                </Field>
                {task.start_date && (
                  <Field label="Start">
                    <span className="font-mono tabular-nums">{date(task.start_date)}</span>
                  </Field>
                )}
                {task.completed_at && (
                  <Field label="Completed">
                    <span className="font-mono tabular-nums">{date(task.completed_at)}</span>
                  </Field>
                )}
                {hours && (
                  <Field label="Hours">
                    <span className="font-mono tabular-nums">
                      {task.actual_hours ?? 0} spent of {task.estimated_hours ?? "?"}
                    </span>
                  </Field>
                )}
                <Field label="Assigned">
                  {assignments === null ? (
                    <Loader2 className="size-4 animate-spin text-ink-300" />
                  ) : assigned.length === 0 && teams === 0 ? (
                    <span className="text-ink-500">Nobody yet</span>
                  ) : (
                    <span className="flex flex-col gap-1.5">
                      {assigned.map((p) => (
                        <span key={p.id} className="flex items-center gap-2">
                          <Avatar name={p.name} seed={p.id} size="sm" />
                          <span className="truncate">{p.name}</span>
                          {p.lead && <span className="text-[12px] text-ink-500">Lead</span>}
                        </span>
                      ))}
                      {teams > 0 && <span className="text-ink-700">{teams === 1 ? "1 team" : `${teams} teams`}</span>}
                    </span>
                  )}
                </Field>
                {projectName && <Field label="Project">{projectName}</Field>}
                <Field label="Created by">{name(task.created_by, "Unknown")}</Field>
                {task.created_at && (
                  <Field label="Created">
                    <span className="font-mono tabular-nums">{date(task.created_at)}</span>
                  </Field>
                )}
                {task.updated_at && (
                  <Field label="Updated">
                    <span className="font-mono tabular-nums">{date(task.updated_at)}</span>
                  </Field>
                )}
              </dl>

              {tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {tags.map((t) => (
                    <span key={t} className="rounded-md bg-ink-100 px-2 py-0.5 text-[12.5px] text-ink-700">
                      {t}
                    </span>
                  ))}
                </div>
              )}

              <Section title="Description">{description ? <RichBody text={description} names={[]} /> : <p className="text-[13.5px] text-ink-500">No description</p>}</Section>

              {remark && (
                <Section title="Remark">
                  <RichBody text={remark} names={[]} />
                </Section>
              )}

              {subtasks.length > 0 && (
                <Section title="Subtasks" count={subtasks.length}>
                  <p className="mb-2 text-[12.5px] text-ink-500">
                    {doneSubtasks} of {subtasks.length} done
                  </p>
                  <div className="flex flex-col gap-1">
                    {subtasks.map((t) => {
                      const [sLabel, sDot] = taskStatus(t);
                      return (
                        <button key={t.id} type="button" onClick={() => onOpenTask(t)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-ink-50">
                          <span className={cn("size-1.5 shrink-0 rounded-full", sDot)} title={sLabel} />
                          <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", isDone(t) ? "text-ink-500 line-through decoration-ink-300" : "text-ink-900")}>{t.name}</span>
                          {t.due_date && <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-500">{date(t.due_date)}</span>}
                        </button>
                      );
                    })}
                  </div>
                </Section>
              )}

              {files.length > 0 && (
                <Section title="Attachments" count={files.length}>
                  <div className="flex flex-col gap-1">
                    {files.map((f, i) => (
                      <button
                        key={`${f.name}-${i}`}
                        type="button"
                        disabled={!f.url}
                        onClick={() => f.url && openExternal(f.url)}
                        className="flex items-center gap-2.5 rounded-lg border border-line px-3 py-2 text-left transition-colors hover:bg-ink-50 disabled:cursor-default"
                      >
                        <FileText className="size-4 shrink-0 text-ink-500" strokeWidth={1.75} />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-900">{f.name}</span>
                        {f.url && <ExternalLink className="size-3.5 shrink-0 text-ink-300" strokeWidth={1.75} />}
                      </button>
                    ))}
                  </div>
                </Section>
              )}

              {extra.length > 0 && (
                <Section title="More details">
                  <dl>
                    {extra.map(([k, v], i) => (
                      <Field key={`${k}-${i}`} label={k}>
                        {/^https?:\/\//.test(v) ? <RichBody text={v} names={[]} /> : v}
                      </Field>
                    ))}
                  </dl>
                </Section>
              )}
            </>
          )}

          {tab === "comments" && (
            <div className="pt-2">
              {comments === null ? (
                <p className="flex items-center gap-2 py-4 text-[13.5px] text-ink-500">
                  <Loader2 className="size-4 animate-spin" />
                  Loading comments
                </p>
              ) : comments.length === 0 ? (
                <p className="py-4 text-[13.5px] text-ink-500">No comments yet</p>
              ) : (
                <ol className="flex flex-col gap-4 py-2">
                  {comments.map((c) => {
                    const who = c.user?.full_name || c.user?.email || name(c.user_id);
                    return (
                      <li key={c.id} className="flex gap-2.5">
                        <Avatar name={who} seed={c.user_id ?? who} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-baseline gap-2">
                            <span className="text-[13.5px] font-medium text-ink-900">{who}</span>
                            <span className="font-mono text-[12px] tabular-nums text-ink-300">{when(c.created_at)}</span>
                          </p>
                          <RichBody text={plain(c.comment)} names={[]} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="mt-2 rounded-lg border border-line-strong bg-surface focus-within:border-ink-300">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void post();
                    }
                  }}
                  rows={3}
                  placeholder="Add a comment"
                  aria-label="Add a comment"
                  className="block w-full resize-none bg-transparent px-3 pt-2 text-[14px] text-ink-900 placeholder:text-ink-300 focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2 px-2 pb-2">
                  <button
                    type="button"
                    onClick={() => void post()}
                    disabled={!draft.trim() || posting}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink-900 px-3 text-[13px] font-medium text-surface transition-colors hover:bg-ink-800 disabled:opacity-40"
                  >
                    {posting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" strokeWidth={1.75} />}
                    Comment
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "activity" && (
            <div className="pt-2">
              {activity === null ? (
                <p className="flex items-center gap-2 py-4 text-[13.5px] text-ink-500">
                  <Loader2 className="size-4 animate-spin" />
                  Loading activity
                </p>
              ) : activity.length === 0 ? (
                <p className="py-4 text-[13.5px] text-ink-500">No activity recorded</p>
              ) : (
                <ol className="relative flex flex-col gap-4 py-2 before:absolute before:bottom-2 before:left-[5px] before:top-3 before:w-px before:bg-line">
                  {activity.map((a) => (
                    <li key={a.id} className="relative flex gap-3 pl-5">
                      <span className="absolute left-0 top-1.5 size-[11px] rounded-full border-2 border-surface bg-ink-300" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] leading-5 text-ink-800">
                          <span className="font-medium text-ink-900">{name(a.actor_id)}</span> {sentence(a.action ?? "updated").toLowerCase()}
                          {a.field_name ? (
                            <>
                              {" "}
                              <span className="text-ink-900">{sentence(a.field_name).toLowerCase()}</span>
                            </>
                          ) : a.entity_type && a.entity_type !== "task" ? (
                            <> a {sentence(a.entity_type).toLowerCase()}</>
                          ) : null}
                        </p>
                        {a.field_name && (a.old_value != null || a.new_value != null) && (
                          <p className="mt-0.5 break-words text-[13px] text-ink-500">
                            {a.old_value != null && <span className="line-through decoration-ink-300">{show(a.old_value)}</span>}
                            {a.old_value != null && a.new_value != null && " → "}
                            {a.new_value != null && <span className="text-ink-800">{show(a.new_value)}</span>}
                          </p>
                        )}
                        <p className="mt-0.5 font-mono text-[12px] tabular-nums text-ink-300">{when(a.created_at.replace(" ", "T"))}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 gap-2 border-t border-line p-3">
        {onShare && (
          <button
            type="button"
            onClick={() => onShare(task)}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-ink-900 px-3 text-[13.5px] font-medium text-surface transition-colors hover:bg-ink-800"
          >
            <MessageSquarePlus className="size-4" strokeWidth={1.75} />
            Share in chat
          </button>
        )}
        <button
          type="button"
          onClick={() => openExternal(`${WEB_APP}/dashboard/tasks?taskId=${task.id}`)}
          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13.5px] font-medium text-ink-800 transition-colors hover:bg-ink-50"
        >
          Open in Rankyfy
          <ExternalLink className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
}
