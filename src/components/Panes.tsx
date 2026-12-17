import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CornerDownRight, ExternalLink, History, Loader2, ScrollText } from "lucide-react";

import { listEdits, listMessages, summarize, type ChatDay, type ChatEdit, type ChatMessage, type ChatPerson, type ChatSummary } from "../lib/chat";
import { SHORT, cn, dayDate, dayLabel, time } from "../lib/format";
import { isDone, taskStatus, type Task } from "../lib/tasks";
import type { Channel } from "../lib/use-chat";
import { draftKey } from "../lib/drafts";
import { useWorkspace } from "../lib/workspace";
import { Composer, type SendInput } from "./Composer";
import { MessageList, WEB_APP, type MessageActions } from "./MessageList";
import { Avatar, PaneHeader, openExternal } from "./ui";

export const pane = "animate-enter flex w-[340px] shrink-0 flex-col border-l border-line bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-[0_16px_48px_rgba(0,0,0,0.18)] max-sm:w-full max-sm:border-l-0";

export function ThreadPane({ root, channel, local, me, people, taskById, tasks, actions, onClose, onSend, onOpenTask, onOutsiders, footer, footerKey }: {
  root: ChatMessage;
  channel: Channel;
  /** Replies already held for this conversation (sent from here). */
  local: ChatMessage[];
  me: string;
  people: Map<string, ChatPerson>;
  taskById: Map<string, Task>;
  tasks: Task[];
  actions?: MessageActions;
  onClose: () => void;
  onSend: (input: SendInput) => Promise<unknown>;
  onOpenTask: (task: Task) => void;
  onOutsiders: (people: ChatPerson[]) => void;
  footer?: React.ReactNode;
  footerKey?: string;
}) {
  const [replies, setReplies] = useState<ChatMessage[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      listMessages(root.conversation_id, { parentId: root.id, limit: 200 })
        .then((r) => alive && setReplies(r))
        .catch(() => alive && setReplies((now) => now ?? []));
    void load();
    const t = window.setInterval(() => document.visibilityState === "visible" && void load(), 5000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [root.id, root.conversation_id, local.length]);
  const fetched = replies ?? [];
  const list = [...fetched, ...local.filter((m) => !fetched.some((r) => r.id === m.id))];

  return (
    <aside className={pane}>
      <PaneHeader icon={<CornerDownRight className="size-4 text-ink-500" strokeWidth={1.75} />} title="Thread" onClose={onClose} />
      <MessageList
        messages={[root, ...list]}
        memberCount={channel.members.length}
        loading={replies === null}
        me={me}
        people={people}
        taskById={taskById}
        emptyText=""
        actions={actions}
        onOpenTask={onOpenTask}
        footer={footer}
        footerKey={footerKey}
      />
      <Composer
        conversationId={channel.conversationId}
        draftKey={draftKey(channel, root.id)}
        project={channel.kind === "project"}
        person={channel.person}
        members={channel.members}
        me={me}
        tasks={tasks}
        compact
        placeholder="Reply"
        onSend={onSend}
        onOutsiders={onOutsiders}
      />
    </aside>
  );
}

/** An AI summary of the open conversation: the day being read, or the last 24 hours. */
export function SummaryPane({ conversationId, day, onClose }: { conversationId: string; day: string | null; onClose: () => void }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; data: ChatSummary } | { status: "error"; message: string }>({ status: "loading" });
  const run = useCallback(async () => {
    setState({ status: "loading" });
    try {
      setState({ status: "ready", data: await summarize(conversationId, day) });
    } catch (err) {
      setState({ status: "error", message: err instanceof Error ? err.message : "Could not summarise this chat." });
    }
  }, [conversationId, day]);
  useEffect(() => {
    void run();
  }, [run]);

  return (
    <aside className={pane}>
      <PaneHeader icon={<ScrollText className="size-4 text-ink-500" strokeWidth={1.75} />} title={`Summary · ${day ? dayLabel(dayDate(day)) : "last 24 hours"}`} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-[13.5px]">
        {state.status === "loading" ? (
          <p className="flex items-center gap-2 text-ink-500">
            <Loader2 className="size-4 animate-spin" />
            Reading the conversation
          </p>
        ) : state.status === "error" ? (
          <div className="flex flex-col gap-2">
            <p className="text-[#b42318] dark:text-[#ff9b8f]">{state.message}</p>
            <button type="button" onClick={() => void run()} className="self-start text-[13px] font-medium text-ink-900 underline decoration-ink-300 underline-offset-2">
              Try again
            </button>
          </div>
        ) : state.data.message_count === 0 ? (
          <p className="text-ink-500">No messages to summarise for this period.</p>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-[14.5px] leading-[22px] text-ink-800">{state.data.summary}</p>
            {state.data.highlights.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-500">Highlights</p>
                <ul className="flex list-disc flex-col gap-1 pl-4 text-ink-800">
                  {state.data.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}
            {state.data.action_items.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-500">Action items</p>
                <div className="flex flex-col gap-1.5">
                  {state.data.action_items.map((a, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-line bg-ink-50 px-2.5 py-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-600" />
                      <span className="flex-1">
                        {a.text}
                        {a.owner_name && <span className="text-ink-500"> · {a.owner_name}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="font-mono text-[12px] text-ink-300">
              From {state.data.message_count} {state.data.message_count === 1 ? "message" : "messages"} · {time(state.data.generated_at)}
              {" · "}
              <button type="button" onClick={() => void run()} className="font-medium text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-ink-900">
                Refresh
              </button>
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}

/** The edit log of one message: each version, oldest first. */
export function EditsPane({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const [edits, setEdits] = useState<ChatEdit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    setEdits(null);
    listEdits(message.id)
      .then((list) => !stale && setEdits(list))
      .catch((err) => !stale && setError(err instanceof Error ? err.message : "Could not load the edits."));
    return () => {
      stale = true;
    };
  }, [message.id, message.edited_at]);

  return (
    <aside className={pane}>
      <PaneHeader icon={<History className="size-4 text-ink-500" strokeWidth={1.75} />} title="Edit history" onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-[13.5px]">
        {error ? (
          <p className="text-[#b42318] dark:text-[#ff9b8f]">{error}</p>
        ) : edits === null ? (
          <p className="flex items-center gap-2 text-ink-500">
            <Loader2 className="size-4 animate-spin" />
            Loading
          </p>
        ) : edits.length === 0 ? (
          <p className="text-ink-500">No earlier versions are kept for this message.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {edits.map((e, i) => (
              <li key={i} className="rounded-xl border border-line bg-ink-50 p-3">
                <p className="mb-2 text-[12px] text-ink-500">
                  {e.editor.name} · {dayLabel(new Date(e.edited_at))}, {time(e.edited_at)}
                </p>
                <p className="text-[12px] font-medium text-ink-300">Before</p>
                <p className="whitespace-pre-wrap break-words text-ink-300 line-through decoration-ink-300/60">{e.old_body}</p>
                <p className="mt-2 text-[12px] font-medium text-ink-300">After</p>
                <p className="whitespace-pre-wrap break-words text-ink-800">{e.new_body}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}

export function DetailsPane({ channel, tasks, me, onMessage, days, day, onPickDay, onClose, onOpenTask }: {
  channel: Channel;
  tasks: Task[];
  me: string;
  onMessage: (person: ChatPerson) => void;
  days: ChatDay[];
  day: string | null;
  onPickDay: (day: string | null) => void;
  onClose: () => void;
  onOpenTask: (task: Task) => void;
}) {
  const [allTasks, setAllTasks] = useState(false);
  const { emailOf, canOpenProject } = useWorkspace();
  const rank: Record<string, number> = { owner: 0, manager: 1, team_lead: 2 };
  const members = [...channel.members].sort((a, b) => (rank[a.role ?? ""] ?? 3) - (rank[b.role ?? ""] ?? 3) || a.name.localeCompare(b.name));
  const open = tasks.filter((t) => !isDone(t));
  const shown = allTasks ? open : open.slice(0, 8);

  return (
    <aside className={cn(pane, "w-[300px]")}>
      <PaneHeader title={channel.kind === "project" ? "Project details" : "Details"} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-2 text-xs font-medium text-ink-500">{channel.kind === "project" ? `People · ${members.length}` : "People"}</p>
        <div className="flex flex-col gap-0.5">
          {members.map((p) => (
            <div key={p.id} className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-ink-50">
              <Avatar name={p.name} seed={p.id} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-ink-900">
                  {p.name}
                  {p.id === me ? " (you)" : ""}
                </span>
                <span className="block truncate text-[12.5px] text-ink-500" title={emailOf(p.id)}>
                  {p.role === "team_lead" ? "Team lead" : p.role === "manager" ? "Manager" : p.role === "owner" ? "Owner" : "Member"}
                  {channel.kind === "direct" && emailOf(p.id) && ` · ${emailOf(p.id)}`}
                </span>
              </span>
              {p.id !== me && channel.kind === "project" && (
                <button
                  type="button"
                  onClick={() => onMessage(p)}
                  aria-label={`Message ${p.name}`}
                  title="Message"
                  className="inline-flex size-7 items-center justify-center rounded-md text-ink-500 opacity-0 transition-[opacity,background-color] hover:bg-surface hover:text-ink-900 focus:opacity-100 group-hover:opacity-100"
                >
                  <CornerDownRight className="size-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="mb-2 mt-5 flex items-center justify-between">
          <p className="text-xs font-medium text-ink-500">{channel.kind === "project" ? "Open tasks" : "Tasks you share"}</p>
          {open.length > 0 && <span className="font-mono text-[12px] tabular-nums text-ink-300">{open.length}</span>}
        </div>
        {shown.length === 0 ? (
          <p className="text-xs text-ink-500">Nothing open.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {shown.map((t) => {
              const [label, dot] = taskStatus(t);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpenTask(t)}
                  title={t.name}
                  className="rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:border-line-strong hover:bg-ink-50"
                >
                  <span className="line-clamp-2 break-words text-[13.5px] font-medium leading-5 text-ink-900">{t.name}</span>
                  <span className="mt-1 flex items-center gap-2 text-[12px] text-ink-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className={cn("size-1.5 rounded-full", dot)} />
                      {label}
                    </span>
                    <span className="font-mono tabular-nums">{t.due_date ? `Due ${SHORT.format(new Date(t.due_date))}` : "No due date"}</span>
                  </span>
                </button>
              );
            })}
            {open.length > 8 && (
              <button
                type="button"
                onClick={() => setAllTasks((v) => !v)}
                className="h-8 rounded-lg text-[13px] font-medium text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900"
              >
                {allTasks ? "Show fewer" : `Show all ${open.length}`}
              </button>
            )}
          </div>
        )}
        {channel.projectId && canOpenProject(channel.projectId) && (
          <button
            type="button"
            onClick={() => openExternal(`${WEB_APP}/dashboard/projects/${channel.projectId}`)}
            className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-ink-700 transition-colors hover:text-ink-900"
          >
            Open project in Rankyfy <ExternalLink className="size-3" strokeWidth={1.75} />
          </button>
        )}

        <div className="mb-2 mt-5 flex items-center justify-between">
          <p className="text-xs font-medium text-ink-500">Chat history</p>
          {days.length > 0 && (
            <span className="font-mono text-[12px] tabular-nums text-ink-300">
              {days.length} {days.length === 1 ? "day" : "days"}
            </span>
          )}
        </div>
        {days.length === 0 ? (
          <p className="text-xs text-ink-500">Days with messages show here.</p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {days.slice(0, 60).map((d) => {
              const active = d.day === day;
              return (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => onPickDay(active ? null : d.day)}
                  aria-pressed={active}
                  className={cn("flex h-8 items-center gap-2.5 rounded-lg px-2 text-left transition-colors hover:bg-ink-50", active && "bg-ink-100 hover:bg-ink-100")}
                >
                  <CalendarDays className={cn("size-4 shrink-0", active ? "text-ink-900" : "text-ink-300")} strokeWidth={1.5} />
                  <span className={cn("flex-1 truncate text-[13.5px]", active ? "font-medium text-ink-900" : "text-ink-800")}>{dayLabel(dayDate(d.day))}</span>
                  <span className="font-mono text-[12px] tabular-nums text-ink-300">{d.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
