import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, CornerDownRight, EyeOff, History, Loader2, MessageSquare, Pencil, Trash2, Undo2 } from "lucide-react";

import type { ChatMessage, ChatPerson } from "../lib/chat";
import { SHORT, cn, dayLabel, localDay, time } from "../lib/format";
import { isDone, sentence, taskStatus, type Task } from "../lib/tasks";
import { Markdown } from "../lib/markdown";
import { Attachments } from "./Attachments";
import { Avatar, useConfirm, useToast } from "./ui";

export const WEB_APP = "https://agency.rankyfy.com";
const ROLE_NAME: Record<string, string> = { team_lead: "Team lead", manager: "Manager", owner: "Owner" };

/** What can be done to a message from the list. */
export interface MessageActions {
  onEdit: (m: ChatMessage, body: string) => Promise<void>;
  /** Unsend your own, or remove another's (lead or owner). */
  onUnsend: (m: ChatMessage) => Promise<void>;
  /** Delete for me only. */
  onHide: (m: ChatMessage) => Promise<void>;
  onShowEdits: (m: ChatMessage) => void;
  /** The workspace owner, or the project's lead, may remove anyone's message. */
  canRemoveOthers: boolean;
}

/** Message text, formatted, with links and @mentions picked out. */
export function RichBody({ text, names, me }: { text: string; names: string[]; me?: string }) {
  return <Markdown text={text} names={names} me={me} />;
}

/** A task linked in a message: what it is, where it stands, when it is due. */
export function TaskCard({ task, onOpen }: { task: Task; onOpen: (task: Task) => void }) {
  const [label, dot] = taskStatus(task);
  const due = task.due_date ? new Date(task.due_date) : null;
  const late = !!due && !isDone(task) && localDay(due) < localDay(new Date());
  const people = task.tagged_users ?? [];
  return (
    <button
      type="button"
      onClick={() => onOpen(task)}
      title="Show task details"
      className="mt-2 flex w-full max-w-[440px] flex-col gap-2 rounded-xl border border-line bg-surface p-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:border-line-strong hover:bg-ink-50"
    >
      <span className={cn("text-[14px] font-medium leading-5 text-ink-900", isDone(task) && "text-ink-500 line-through decoration-ink-300")}>{task.name}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-500">
        <span className="inline-flex items-center gap-1.5">
          <span className={cn("size-1.5 rounded-full", dot)} />
          {label}
        </span>
        {due && <span className={cn("font-mono tabular-nums", late && "text-[#dc2626] dark:text-[#ff8a80]")}>{late ? "Overdue · " : "Due "}{SHORT.format(due)}</span>}
        {task.priority && <span>{sentence(task.priority)} priority</span>}
        {people.length > 0 && (
          <span className="ml-auto flex -space-x-1.5">
            {people.slice(0, 3).map((p) => (
              <span key={p.id} className="rounded-full ring-2 ring-surface">
                <Avatar name={p.name} seed={p.id} size="sm" />
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

/** Who has read a message: under the latest one, and in the bar that hovering shows for the others. */
function SeenBy({ message, others, inBar }: { message: ChatMessage; others: number; inBar?: boolean }) {
  if (message.seen_count == null) return null;
  const seen = message.seen_by ?? [];
  const count = message.seen_count;
  const label =
    count === 0
      ? "Not seen yet"
      : others > 0 && count >= others
        ? "Seen by everyone"
        : `Seen by ${seen
            .slice(0, 3)
            .map((p) => p.name.split(" ")[0])
            .join(", ")}${count > 3 ? ` and ${count - 3} more` : ""}${others ? ` · ${count} of ${others}` : ""}`;
  return (
    <span
      title={seen.map((p) => p.name).join(", ") || undefined}
      className={cn("items-center gap-1 text-[12.5px]", inBar ? "inline-flex h-7 max-w-60 border-r border-line px-2" : "mt-1 flex", count > 0 ? "text-[#0f766e] dark:text-[#5eead4]" : "text-ink-300")}
    >
      <CheckCheck className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
    </span>
  );
}

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex size-7 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900"
    >
      {children}
    </button>
  );
}

export function MessageList({ messages, memberCount, loading, me, people, taskById, emptyText, onOpenThread, onOpenTask, actions, footer, footerKey }: {
  messages: ChatMessage[];
  /** Everyone in the conversation, the caller included. */
  memberCount: number;
  loading: boolean;
  me: string;
  people: Map<string, ChatPerson>;
  taskById: Map<string, Task>;
  emptyText: string;
  onOpenThread?: (m: ChatMessage) => void;
  onOpenTask: (task: Task) => void;
  actions?: MessageActions;
  /** Shown after the last message, such as notes only the sender sees. */
  footer?: React.ReactNode;
  /** Changes when the footer does, to bring it into view. */
  footerKey?: string;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [editing, setEditing] = useState<{ id: string; text: string; saving: boolean } | null>(null);
  const names = useMemo(
    () =>
      [...people.values()]
        .map((p) => p.name)
        .filter(Boolean)
        .sort((a, b) => b.length - a.length),
    [people],
  );
  const myName = people.get(me)?.name;

  const run = async (work: () => Promise<void>, failed: string) => {
    try {
      await work();
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : failed);
    }
  };
  const saveEdit = async (m: ChatMessage) => {
    if (!editing || !actions) return;
    const body = editing.text.trim();
    if (!body || body === m.body) return setEditing(null);
    setEditing({ ...editing, saving: true });
    try {
      await actions.onEdit(m, body);
      setEditing(null);
    } catch (err) {
      setEditing((now) => (now ? { ...now, saving: false } : now));
      toast(err instanceof Error && err.message ? err.message : "The message could not be edited");
    }
  };

  // Follow new messages while the reader is at the bottom; leave them be when they scrolled up.
  const lastId = messages[messages.length - 1]?.id;
  const lastMine = messages[messages.length - 1]?.author.id === me;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && (stick.current || lastMine)) el.scrollTop = el.scrollHeight;
  }, [lastId, lastMine]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && footerKey) el.scrollTop = el.scrollHeight;
  }, [footerKey]);
  useEffect(() => {
    stick.current = true;
  }, [messages[0]?.conversation_id]);

  if (loading && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13.5px] text-ink-500">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Loading messages
      </div>
    );
  }
  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="inline-flex size-10 items-center justify-center rounded-xl border border-line bg-ink-50 text-ink-500">
          <MessageSquare className="size-5" strokeWidth={1.5} />
        </span>
        <p className="max-w-xs text-[13.5px] leading-5 text-ink-500">{emptyText}</p>
        {footer && <div className="w-full max-w-xl text-left">{footer}</div>}
      </div>
    );
  }

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 compact:py-2"
    >
      <div className="mx-auto max-w-[880px]">
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const at = new Date(m.created_at);
          const newDay = !prev || localDay(new Date(prev.created_at)) !== localDay(at);
          const grouped = !newDay && !!prev && prev.author.id === m.author.id && !prev.removed && at.getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
          const name = people.get(m.author.id)?.name ?? m.author.name;
          const role = people.get(m.author.id)?.role ?? m.author.role ?? "";
          const task = m.task_id ? taskById.get(m.task_id) : undefined;
          const mentionsMe = m.mentions.includes(me);
          const mine = m.author.id === me;
          const isEditing = editing?.id === m.id;
          const canAct = !!actions && !m.pending && !isEditing;
          const isLast = i === messages.length - 1;
          const seenInBar = !isLast && !m.pending && m.seen_count != null;
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="my-4 flex items-center gap-3 first:mt-0" role="separator">
                  <span className="h-px flex-1 bg-line" />
                  <span className="text-[12.5px] font-medium text-ink-500">{dayLabel(at)}</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              )}
              <div
                className={cn(
                  "group relative flex gap-3 rounded-lg px-2 py-1 transition-colors hover:bg-ink-50 compact:py-0.5",
                  grouped ? "mt-0" : "mt-3 compact:mt-1.5",
                  mentionsMe && !m.removed && "bg-brand-50 shadow-[inset_2px_0_0_var(--color-brand-600)] hover:bg-brand-50",
                )}
              >
                {(canAct || seenInBar) && (
                  <div className="absolute -top-3.5 right-2 z-10 hidden items-center gap-0.5 rounded-lg border border-line-strong bg-surface p-0.5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] group-focus-within:flex group-hover:flex">
                    {seenInBar && <SeenBy message={m} others={Math.max(0, memberCount - 1)} inBar />}
                    {canAct && onOpenThread && !m.removed && (
                      <ActionButton label="Reply in thread" onClick={() => onOpenThread(m)}>
                        <CornerDownRight className="size-3.5" strokeWidth={1.75} />
                      </ActionButton>
                    )}
                    {canAct && mine && !m.removed && (
                      <ActionButton label="Edit" onClick={() => setEditing({ id: m.id, text: m.body, saving: false })}>
                        <Pencil className="size-3.5" strokeWidth={1.75} />
                      </ActionButton>
                    )}
                    {canAct && !m.removed && (mine || actions.canRemoveOthers) && (
                      <ActionButton
                        label={mine ? "Unsend for everyone" : "Remove for everyone"}
                        onClick={async () => {
                          const ok = await confirm(mine ? "Unsend this message for everyone?" : "Remove this message for everyone?", mine ? "Unsend" : "Remove");
                          if (ok) void run(() => actions.onUnsend(m), "The message could not be removed");
                        }}
                      >
                        {mine ? <Undo2 className="size-3.5" strokeWidth={1.75} /> : <Trash2 className="size-3.5" strokeWidth={1.75} />}
                      </ActionButton>
                    )}
                    {canAct && (
                      <ActionButton
                        label="Delete for me"
                        onClick={async () => {
                          if (await confirm("Delete this message for you? Others will still see it.", "Delete for me")) void run(() => actions.onHide(m), "The message could not be deleted");
                        }}
                      >
                        <EyeOff className="size-3.5" strokeWidth={1.75} />
                      </ActionButton>
                    )}
                  </div>
                )}
                <div className="w-8 shrink-0 pt-0.5">
                  {grouped ? (
                    <span className="hidden pt-0.5 text-right font-mono text-[11px] tabular-nums text-ink-300 group-hover:block">{time(m.created_at).replace(/\s?[ap]m$/i, "")}</span>
                  ) : (
                    <Avatar name={name} seed={m.author.id} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  {!grouped && (
                    <div className="flex items-baseline gap-2">
                      <span className="text-[14.5px] font-semibold text-ink-900">{name}</span>
                      {ROLE_NAME[role] && <span className="text-[12.5px] text-ink-500">{ROLE_NAME[role]}</span>}
                      <span className="font-mono text-[12px] tabular-nums text-ink-300">{time(m.created_at)}</span>
                    </div>
                  )}
                  {m.removed ? (
                    <p className="text-[14px] text-ink-300">
                      {m.removed_by && m.removed_by.id !== m.author.id
                        ? `Message removed by ${m.removed_by.id === me ? "you" : m.removed_by.name}`
                        : `${mine ? "You" : name} unsent a message`}
                    </p>
                  ) : isEditing ? (
                    <div className="mt-1">
                      <textarea
                        value={editing.text}
                        autoFocus
                        rows={Math.min(6, Math.max(2, editing.text.split("\n").length))}
                        onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void saveEdit(m);
                          }
                          if (e.key === "Escape") setEditing(null);
                        }}
                        className="w-full resize-none rounded-lg border border-brand-300 bg-surface px-3 py-2 text-[14.5px] text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
                      />
                      <div className="mt-1.5 flex items-center gap-2 text-[12.5px]">
                        <button
                          type="button"
                          disabled={editing.saving}
                          onClick={() => void saveEdit(m)}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-ink-900 px-3 font-medium text-surface transition-colors hover:bg-ink-800 disabled:opacity-60"
                        >
                          {editing.saving && <Loader2 className="size-3 animate-spin" />}Save
                        </button>
                        <button type="button" onClick={() => setEditing(null)} className="h-7 rounded-md border border-line-strong px-3 font-medium text-ink-800 transition-colors hover:bg-ink-50">
                          Cancel
                        </button>
                        <span className="text-ink-300">Enter to save · Esc to cancel</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      {m.body.trim() && <RichBody text={m.body} names={names} me={myName} />}
                      {m.attachments && m.attachments.length > 0 && <Attachments files={m.attachments} />}
                      {m.edited_at && (
                        <button
                          type="button"
                          onClick={() => actions?.onShowEdits(m)}
                          title="See what changed"
                          className="inline-flex items-center gap-1 text-[12.5px] text-ink-300 transition-colors hover:text-ink-700"
                        >
                          <History className="size-3" strokeWidth={1.75} />
                          edited
                        </button>
                      )}
                    </>
                  )}
                  {task && !m.removed && <TaskCard task={task} onOpen={onOpenTask} />}
                  {onOpenThread && !m.removed && !m.pending && m.reply_count > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenThread(m)}
                      className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 -ml-1.5 text-[13px] font-medium text-ink-700 transition-colors hover:bg-ink-100 hover:text-ink-900"
                    >
                      <CornerDownRight className="size-3.5 text-ink-300" strokeWidth={1.75} />
                      {m.reply_count} {m.reply_count === 1 ? "reply" : "replies"}
                    </button>
                  )}
                  {m.pending ? (
                    <span className="mt-1 flex items-center gap-1 text-[12.5px] text-ink-300">
                      <Loader2 className="size-3 animate-spin" />
                      Sending
                    </span>
                  ) : (
                    isLast && <SeenBy message={m} others={Math.max(0, memberCount - 1)} />
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
        {footer}
      </div>
    </div>
  );
}
