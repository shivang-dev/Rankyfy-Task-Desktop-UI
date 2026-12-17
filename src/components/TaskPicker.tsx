import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";

import type { ChatPerson } from "../lib/chat";
import { SHORT, cn, localDay } from "../lib/format";
import { isDone, splitSource, taskStatus, type Task } from "../lib/tasks";
import { useWorkspace, type AddScope } from "../lib/workspace";
import { useHelp } from "./Help";
import { Kbd, Modal, Segmented, useToast } from "./ui";

type View = "all" | "mine" | "overdue" | "week" | "done";
const VIEWS: Array<[View, string]> = [["all", "All"], ["mine", "Yours"], ["overdue", "Overdue"], ["week", "Due this week"], ["done", "Done"]];
const SHOWN = 80;
const MANUAL = "Added by hand";

const dueDay = (t: Task) => t.due_date?.slice(0, 10) ?? null;

/**
 * Picks a task to link in a message. In a direct message it starts with the
 * tasks of the other person, and offers to add them to one they are not on,
 * as they could not open its link.
 */
export function TaskPicker({ tasks, me, person, onPick, onClose }: {
  tasks: Task[];
  me: string;
  person?: ChatPerson | null;
  onPick: (t: Task) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const help = useHelp();
  const space = useWorkspace();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("all");
  const [source, setSource] = useState("");
  const [scope, setScope] = useState<"shared" | "all">(person ? "shared" : "all");
  const [cursor, setCursor] = useState(0);
  /** A task the other person is not on, waiting for what to do about it. */
  const [asking, setAsking] = useState<Task | null>(null);
  const [adding, setAdding] = useState<AddScope | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const first = person?.name.split(" ")[0] ?? "";

  const found = useMemo(() => {
    const now = new Date();
    const today = localDay(now);
    const week = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
    const mine = (t: Task) => space.isAssigned(t, me);
    const inView = (t: Task, v: View) => {
      const due = dueDay(t);
      if (v === "all") return true;
      if (v === "done") return isDone(t);
      if (isDone(t)) return false;
      if (v === "mine") return mine(t);
      return !!due && (v === "overdue" ? due < today : due >= today && due <= week);
    };
    const sourceOf = (t: Task) => splitSource(t.name).source ?? MANUAL;
    const shared = person ? tasks.filter((t) => space.isOnTask(t, person.id)) : tasks;
    const term = query.trim().toLowerCase();
    const searched = (scope === "shared" ? shared : tasks).filter((t) => !term || `${t.name} ${space.projectName(t.project_id) ?? ""}`.toLowerCase().includes(term));

    // Each count allows for the other filter, so it is what a click would show.
    const counts = Object.fromEntries(VIEWS.map(([v]) => [v, searched.filter((t) => inView(t, v) && (!source || sourceOf(t) === source)).length])) as Record<View, number>;
    const sources = new Map<string, number>();
    for (const t of searched) if (inView(t, view)) sources.set(sourceOf(t), (sources.get(sourceOf(t)) ?? 0) + 1);

    const matched = searched
      .filter((t) => inView(t, view) && (!source || sourceOf(t) === source))
      .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || Number(mine(b)) - Number(mine(a)) || (dueDay(a) ?? "9999").localeCompare(dueDay(b) ?? "9999"));
    const groups = new Map<string, Task[]>();
    for (const t of matched.slice(0, SHOWN)) groups.set(t.project_id ?? "", [...(groups.get(t.project_id ?? "") ?? []), t]);
    return {
      groups: [...groups].map(([id, list]) => ({ id, name: id ? (space.projectName(id) ?? "Another project") : "No project", list })),
      flat: [...groups.values()].flat(),
      total: matched.length,
      counts,
      sources: [...sources].sort((a, b) => b[1] - a[1]),
      shared: shared.length,
      today,
    };
  }, [tasks, query, view, source, scope, person, me, space]);

  useEffect(() => {
    setCursor(0);
    setAsking(null);
  }, [query, view, source, scope]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const choose = (t: Task) => (!person || space.isOnTask(t, person.id) ? onPick(t) : setAsking(t));
  const add = async (t: Task, to: AddScope) => {
    if (!person) return;
    setAdding(to);
    try {
      if (to === "task") await space.addToTask(t, person.id);
      else await space.addToProject(t.project_id!, [person.id]);
      toast(`${person.name} added to the ${to}`, "info");
      onPick(t);
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : `Could not add ${first} to the ${to}`);
      setAdding(null);
    }
  };
  const filtered = view !== "all" || !!source;
  const clear = () => {
    setView("all");
    setSource("");
  };
  const mayAdd = asking ? { task: space.canAdd(asking, "task"), project: space.canAdd(asking, "project") } : null;
  const button = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-50";
  let index = -1;

  return (
    <Modal label="Link a task" onClose={onClose} top className="flex max-h-[76vh] max-w-xl flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 px-4 pt-3">
        <Search className="size-4 shrink-0 text-ink-500" strokeWidth={1.75} />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, Math.min(found.flat.length - 1, c + (e.key === "ArrowDown" ? 1 : -1))));
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing && found.flat[cursor]) {
              e.preventDefault();
              choose(found.flat[cursor]);
            }
          }}
          placeholder="Find a task or project"
          aria-label="Find a task or project"
          aria-controls="task-list"
          className="h-9 min-w-0 flex-1 bg-transparent text-[14.5px] text-ink-900 placeholder:text-ink-300 focus:outline-none"
        />
        {person && (
          <Segmented
            label="Which tasks"
            value={scope}
            onChange={setScope}
            options={[{ value: "shared", label: `With ${first} ${found.shared}` }, { value: "all", label: `All ${tasks.length}` }]}
          />
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-3 pb-3 pt-2">
        {VIEWS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors", view === v ? "bg-ink-100 font-medium text-ink-900" : "text-ink-500 hover:bg-ink-50 hover:text-ink-900")}
          >
            {label}
            <span className="font-mono text-[12px] tabular-nums text-ink-300">{found.counts[v]}</span>
          </button>
        ))}
        {(found.sources.length > 1 || source) && (
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            aria-label="Source"
            className="ml-auto h-7 max-w-44 rounded-md border border-line bg-surface px-1.5 text-[13px] text-ink-700 focus:outline-none"
          >
            <option value="">Any source</option>
            {found.sources.map(([name, n]) => (
              <option key={name} value={name}>{`${name} (${n})`}</option>
            ))}
            {source && !found.sources.some(([name]) => name === source) && <option value={source}>{`${source} (0)`}</option>}
          </select>
        )}
      </div>

      <div ref={listRef} id="task-list" role="listbox" aria-label="Tasks" className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {found.flat.length === 0 && (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-[13.5px] text-ink-500">
            <p>{query.trim() || filtered ? "No task matches" : person && scope === "shared" ? `${first} is not on any task you can see` : "No tasks to link yet"}</p>
            {filtered ? (
              <button type="button" onClick={clear} className="font-medium text-ink-900 underline decoration-ink-300 underline-offset-2">Clear filters</button>
            ) : (
              person && scope === "shared" && (
                <button type="button" onClick={() => setScope("all")} className="font-medium text-ink-900 underline decoration-ink-300 underline-offset-2">Look in all tasks</button>
              )
            )}
          </div>
        )}
        {found.groups.map((g) => (
          <Fragment key={g.id}>
            <p className="flex items-center justify-between px-2.5 pb-1 pt-3 text-[12.5px] font-medium text-ink-500 first:pt-1.5">
              <span className="truncate">{g.name}</span>
              <span className="font-mono text-[12px] tabular-nums text-ink-300">{g.list.length}</span>
            </p>
            {g.list.map((t) => {
              const i = ++index;
              const { title, source: from } = splitSource(t.name);
              const [label, dot] = taskStatus(t);
              const late = !isDone(t) && !!t.due_date && dueDay(t)! < found.today;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  data-index={i}
                  onMouseMove={() => setCursor(i)}
                  onClick={() => choose(t)}
                  title={t.name}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left", i === cursor && "bg-ink-100")}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13.5px] text-ink-900", isDone(t) && "text-ink-500 line-through decoration-ink-300")}>{title}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-[12.5px] text-ink-500">
                      <span className="inline-flex shrink-0 items-center gap-1.5"><span className={cn("size-1.5 rounded-full", dot)} />{label}</span>
                      {t.due_date && !isDone(t) && <span className={cn("shrink-0 tabular-nums", late && "text-[#dc2626] dark:text-[#ff8a80]")}>{late ? "Overdue, " : "Due "}{SHORT.format(new Date(t.due_date))}</span>}
                      {from && <span className="truncate">{from}</span>}
                    </span>
                  </span>
                  {person && !space.isOnTask(t, person.id) ? (
                    <span className="shrink-0 text-[12.5px] text-ink-500">{first} is not on it</span>
                  ) : (
                    space.isAssigned(t, me) && <span className="shrink-0 text-[12.5px] text-ink-500">Yours</span>
                  )}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>

      {asking && person ? (
        <div role="group" aria-label={`${first} is not on this task`} className="shrink-0 border-t border-line bg-ink-50 px-4 py-3">
          <p className="text-[13.5px] leading-5 text-ink-800">
            {first} is not on <span className="font-medium text-ink-900">{splitSource(asking.name).title}</span>, so the link will not open for them.
            {!mayAdd?.task && !mayAdd?.project && " You cannot add people to it yourself."}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {mayAdd?.task && (
              <button type="button" disabled={!!adding} onClick={() => void add(asking, "task")} className={cn(button, "bg-ink-900 text-surface hover:bg-ink-800")}>
                {adding === "task" && <Loader2 className="size-3.5 animate-spin" />}Add to task and link
              </button>
            )}
            {mayAdd?.project && (
              <button type="button" disabled={!!adding} onClick={() => void add(asking, "project")} className={cn(button, "max-w-64 border border-line-strong bg-surface text-ink-800 hover:bg-ink-100")}>
                {adding === "project" && <Loader2 className="size-3.5 animate-spin" />}
                <span className="truncate">Add to {space.projectName(asking.project_id) ?? "its project"} and link</span>
              </button>
            )}
            {!mayAdd?.task && !mayAdd?.project && (
              <button type="button" onClick={() => help("access")} className={cn(button, "border border-line-strong bg-surface text-ink-800 hover:bg-ink-100")}>Who to ask</button>
            )}
            <button type="button" disabled={!!adding} onClick={() => onPick(asking)} className={cn(button, "text-ink-700 hover:bg-ink-100")}>Link anyway</button>
            <button type="button" disabled={!!adding} onClick={() => setAsking(null)} className={cn(button, "ml-auto text-ink-500 hover:bg-ink-100")}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-4 py-2 text-[12.5px] text-ink-500">
          <span>{found.total > found.flat.length ? `First ${found.flat.length} of ${found.total}, search to narrow down` : `${found.total} ${found.total === 1 ? "task" : "tasks"}`}</span>
          <span className="flex items-center gap-1 max-sm:hidden"><Kbd>↑</Kbd><Kbd>↓</Kbd> to move · <Kbd>Enter</Kbd> to link</span>
        </div>
      )}
    </Modal>
  );
}
