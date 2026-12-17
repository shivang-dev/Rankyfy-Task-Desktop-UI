import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, ExternalLink, Hash, LogOut, PanelLeft, PanelRight, Pencil, PlugZap, ScrollText, Search, Settings2 } from "lucide-react";

import logo from "../assets/logo.png";
import { flashWindow, keepRunning, newAlerts, seenNow, showAlerts, showUnread, type Seen } from "../lib/alerts";
import { useAuth, type Me } from "../lib/auth";
import { summaryAccess, type ChatMessage, type ChatPerson } from "../lib/chat";
import { draftKey, useDrafts, type Draft } from "../lib/drafts";
import { cn, dayDate, dayLabel, listTime, snippet } from "../lib/format";
import { plainText } from "../lib/markdown";
import { isUrgent, useNotifications, type Notice } from "../lib/notifications";
import { MOD, SIDEBAR_MAX, SIDEBAR_MIN, useSettings } from "../lib/settings";
import { playSound, shake, speak } from "../lib/sound";
import { isWork, listMyTasks, type Task } from "../lib/tasks";
import { useChat, type Channel } from "../lib/use-chat";
import { WorkspaceProvider, useWorkspaceData } from "../lib/workspace";
import { Composer } from "./Composer";
import { MessageList, WEB_APP, type MessageActions } from "./MessageList";
import { NoChat } from "./NoChat";
import { BellButton, NotificationsDialog } from "./Notifications";
import { OutsiderNote, type Outsiders } from "./OutsiderNote";
import { DetailsPane, EditsPane, SummaryPane, ThreadPane, pane } from "./Panes";
import { TaskPane } from "./TaskPane";
import { SettingsDialog } from "./SettingsDialog";
import { useHelp } from "./Help";
import { Avatar, IconButton, Kbd, ProjectMark, openExternal, useConfirm, useToast } from "./ui";

type Side =
  | { kind: "details" }
  | { kind: "thread"; root: ChatMessage }
  | { kind: "summary" }
  | { kind: "edits"; message: ChatMessage }
  | { kind: "task"; task: Task; from: Side }
  | null;

const TASKS_POLL_MS = 120_000;

/** Whether the window (in CSS pixels, so after zoom) is narrower than this. */
function useNarrower(px: number) {
  const query = `(max-width: ${px - 1}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return narrow;
}

export function ChatScreen({ me }: { me: Me }) {
  const { signOut } = useAuth();
  const { settings, set } = useSettings();
  const toast = useToast();
  const confirm = useConfirm();
  const myName = me.full_name || me.email;
  const chat = useChat({ id: me.id, name: myName });
  const narrow = useNarrower(768);
  const wide = !useNarrower(1280);
  const [showSettings, setShowSettings] = useState(false);
  const space = useWorkspaceData({ me: me.id, channels: chat.channels, people: chat.people, onChanged: () => void chat.retry() });
  const drafts = useDrafts(me.id);

  /* ── tasks, for cards, the picker and the details pane ── */
  const [tasks, setTasks] = useState<Task[]>([]);
  const loadTasks = useCallback(async () => {
    const list = await listMyTasks();
    setTasks(list);
    return list;
  }, []);
  useEffect(() => {
    const load = () => void loadTasks().catch(() => {});
    load();
    const t = window.setInterval(load, TASKS_POLL_MS);
    return () => window.clearInterval(t);
  }, [loadTasks]);
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  /* ── who may summarise: the server decides ── */
  const [canSummarize, setCanSummarize] = useState(false);
  useEffect(() => {
    if (chat.status !== "ready") return;
    summaryAccess()
      .then((a) => setCanSummarize(a.can_summarize))
      .catch(() => setCanSummarize(false));
  }, [chat.status]);

  /* ── side pane ── */
  const detailsFirst = settings.detailsByDefault && wide;
  const [side, setSide] = useState<Side>(() => (detailsFirst ? { kind: "details" } : null));
  const openKey = chat.open?.key;
  useEffect(() => setSide((now) => (now?.kind === "details" || detailsFirst ? (detailsFirst ? { kind: "details" } : null) : null)), [openKey, detailsFirst]);

  /* ── narrow windows show the list or the conversation ── */
  const [listOnNarrow, setListOnNarrow] = useState(true);
  // A task opened from a notification is shown without a conversation behind it.
  const showList = narrow ? (listOnNarrow || !chat.open) && side?.kind !== "task" : !settings.sidebarCollapsed;
  const showConversation = !narrow || !showList;

  // Open the most recent conversation once the list is there (wide windows only).
  useEffect(() => {
    if (chat.open || chat.channels.length === 0 || narrow) return;
    const first = [...chat.channels].filter((c) => c.conversationId).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? chat.channels[0];
    void chat.select(first.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.channels.length]);

  /* ── the bell: task alerts and everything else that is not a chat message ── */
  const [showBell, setShowBell] = useState(false);
  const bell = useNotifications((fresh) => {
    if (!space.mayChat) return;
    const urgent = fresh.some(isUrgent);
    if (settings.sound) playSound(urgent ? "urgent" : "alert");
    if (settings.shake) shake(urgent);
    const first = fresh.find(isUrgent) ?? fresh[0];
    const text = fresh.length > 1 ? `${first.title}, and ${fresh.length - 1} more` : first.title;
    if (settings.speak) speak(urgent ? `Needs your attention. ${text}` : text);
    void loadTasks().catch(() => {});
    if (chat.isLooking) {
      if (!showBell) toast(text, urgent ? "error" : "info");
      return;
    }
    if (settings.notify) {
      showAlerts(
        fresh.length > 3
          ? [{ title: urgent ? "Needs your attention" : "Rankyfy Task", body: text }]
          : fresh.map((n) => ({ title: n.title, body: isUrgent(n) ? `Needs your attention. ${n.description}` : n.description })),
      );
    }
    if (settings.flashOnMessage) flashWindow();
  });
  const { readTask } = bell;
  const shownTask = side?.kind === "task" ? side.task.id : null;
  useEffect(() => {
    if (shownTask) readTask(shownTask);
  }, [shownTask, readTask]);

  const help = useHelp();
  const openNotice = async (n: Notice) => {
    bell.read(n);
    setShowBell(false);
    if (n.entity_type === "task" && n.entity_id) {
      const has = (list: Task[]) => list.find((t) => t.id === n.entity_id);
      const task = has(tasks) ?? has(await loadTasks().catch(() => []));
      if (task) {
        setSide({ kind: "task", task, from: null });
        return;
      }
      // The web app would not open it either. A link to its project still helps.
      if (!n.action_url.startsWith("/dashboard/projects/")) {
        toast("This task is not assigned to you or your team, so it cannot be opened", "info", { label: "Who to ask", run: () => help("access") });
        return;
      }
    }
    // The rest has no place in this app.
    if (n.action_url.startsWith("/")) openExternal(`${WEB_APP}${n.action_url}`);
  };

  /* ── unread in the window title and on the app icon ── */
  const allUnread = space.mayChat ? chat.totalUnread + bell.unread : 0;
  useEffect(() => showUnread(allUnread), [allUnread]);
  useEffect(() => () => showUnread(0), []);

  /* ── new messages: a sound, and a notification while they are not looking ── */
  const seen = useRef<Seen | null>(null);
  useEffect(() => {
    if (chat.status !== "ready") return;
    const before = seen.current;
    seen.current = seenNow(chat.channels);
    if (!before || !space.mayChat) return;
    // The open conversation is in front of them already.
    const unseen = chat.isLooking ? chat.channels.filter((c) => c.key !== openKey) : chat.channels;
    const alerts = newAlerts(before, unseen, me.id);
    if (alerts.length === 0) return;
    if (settings.sound) playSound("message");
    if (chat.isLooking) return;
    if (settings.shake) shake();
    if (settings.notify) showAlerts(alerts);
    if (settings.flashOnMessage) flashWindow();
  }, [chat.status, chat.channels, chat.isLooking, space.mayChat, me.id, openKey, settings.notify, settings.sound, settings.shake, settings.flashOnMessage]);

  /* ── closing the window keeps the app in the tray, while signed in ── */
  useEffect(() => {
    keepRunning(settings.keepRunning);
    return () => keepRunning(false);
  }, [settings.keepRunning]);

  /* ── conversation list ── */
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const term = query.trim().toLowerCase();
  const match = (c: Channel) => !term || c.name.toLowerCase().includes(term) || (c.domain ?? "").toLowerCase().includes(term);
  const projectChannels = chat.channels.filter((c) => c.kind === "project" && match(c)).sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  const dmChannels = chat.channels.filter((c) => c.kind === "direct" && match(c)).sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  const [allPeople, setAllPeople] = useState(false);
  const peopleShown = allPeople || term ? dmChannels : dmChannels.slice(0, 10);

  const select = useCallback(
    (key: string) => {
      setListOnNarrow(false);
      return chat.select(key).catch((err) => toast(err instanceof Error ? err.message : "Could not open that conversation"));
    },
    [chat, toast],
  );

  /* ── keyboard ── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        if (narrow) setListOnNarrow(true);
        else if (settings.sidebarCollapsed) set("sidebarCollapsed", false);
        window.setTimeout(() => {
          searchRef.current?.focus();
          searchRef.current?.select();
        });
      } else if (mod && key === "b" && !narrow) {
        e.preventDefault();
        set("sidebarCollapsed", !settings.sidebarCollapsed);
      } else if (mod && key === ",") {
        e.preventDefault();
        setShowSettings(true);
      } else if (e.key === "Escape" && side && !showSettings && !document.querySelector('[role="dialog"]')) {
        setSide(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [narrow, settings.sidebarCollapsed, set, side, showSettings]);

  /* ── sidebar width, dragged by its edge ── */
  const dragging = useRef(false);
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    dragging.current = true;
    const startX = e.clientX;
    const startW = settings.sidebarWidth;
    const move = (ev: PointerEvent) => set("sidebarWidth", Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startW + ev.clientX - startX))));
    const up = () => {
      dragging.current = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ── the open conversation ── */
  const open = chat.open;
  const channelTasks = useMemo(() => {
    if (!open) return [];
    if (open.projectId) return tasks.filter((t) => t.project_id === open.projectId && isWork(t));
    const other = open.person?.id;
    return tasks.filter((t) => !!other && isWork(t) && (t.created_by === other || space.isAssigned(t, other)));
  }, [open, tasks, space]);
  /** What can be linked: in a direct message, any task, as the other person can be added to it. */
  const linkable = useMemo(() => (open?.kind === "direct" ? tasks.filter(isWork) : channelTasks), [open?.kind, tasks, channelTasks]);
  const actions: MessageActions = {
    onEdit: (m, body) => chat.edit(m, body),
    onUnsend: (m) => chat.unsend(m),
    onHide: async (m) => {
      await chat.hide(m);
      setSide((now) => ((now?.kind === "thread" && now.root.id === m.id) || (now?.kind === "edits" && now.message.id === m.id) ? null : now));
    },
    onShowEdits: (m) => setSide({ kind: "edits", message: m }),
    canRemoveOthers: space.canRemoveOthers(open?.projectId ?? null),
  };

  /* ── people named in a message who are not in that chat ── */
  const [outsiders, setOutsiders] = useState<Outsiders[]>([]);
  const noteOutsiders = (channel: Channel, threadId: string | null) => (people: ChatPerson[]) =>
    setOutsiders((all) => [...all, { id: `${channel.key}-${Date.now()}`, channelKey: channel.key, threadId, people, status: "idle" }]);
  const addOutsiders = async (note: Outsiders, channel: Channel) => {
    const mark = (status: Outsiders["status"]) => setOutsiders((all) => all.map((n) => (n.id === note.id ? { ...n, status } : n)));
    mark("adding");
    try {
      await space.addToProject(channel.projectId!, note.people.map((p) => p.id));
    } catch (err) {
      mark("idle");
      toast(err instanceof Error && err.message ? err.message : "Could not add them to the project");
      return;
    }
    mark("done");
    // Naming them again, now that they are on the project, is what tells them.
    const tags = note.people.map((p) => `@${p.name}`).join(" ");
    await chat
      .send({ body: `${tags} you've been added to ${channel.name}. You were mentioned in the message above.`, mentions: note.people.map((p) => p.id), parentId: note.threadId })
      .catch(() => toast("They were added, but the message to tell them was not sent"));
  };
  const notesFor = (channel: Channel, threadId: string | null) => {
    const list = outsiders.filter((n) => n.channelKey === channel.key && n.threadId === threadId);
    return {
      footerKey: list.map((n) => `${n.id}:${n.status}`).join(),
      footer: list.map((n) => (
        <OutsiderNote
          key={n.id}
          note={n}
          projectName={channel.kind === "project" ? channel.name : null}
          canAdd={space.canAddToProject(channel.projectId)}
          onAdd={() => void addOutsiders(n, channel)}
          onDismiss={() => setOutsiders((all) => all.filter((x) => x.id !== n.id))}
        />
      )),
    };
  };
  const topLevel = chat.messages.filter((m) => !m.parent_id);
  // A task opened from a list goes back to that list; the latest copy of it is shown.
  const openTask = (task: Task) => setSide((now) => ({ kind: "task", task, from: now?.kind === "task" ? now.from : now }));
  const [linkTask, setLinkTask] = useState<{ task: Task; key: string } | null>(null);
  const toggleSide = (kind: "details" | "summary") => setSide((now) => (now?.kind === kind ? null : { kind }));

  if (!space.mayChat) return <NoChat onSignOut={() => void signOut()} />;

  return (
    <WorkspaceProvider value={space}>
    <div className="flex h-full bg-canvas">
      {/* ── conversations ── */}
      {showList && (
        <aside
          className={cn("relative flex shrink-0 flex-col border-r border-line bg-canvas", narrow && "w-full border-r-0")}
          style={narrow ? undefined : { width: settings.sidebarWidth }}
          aria-label="Conversations"
        >
          <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
            <img src={logo} alt="" className="size-7 object-contain" />
            <span className="flex-1 truncate text-[15px] font-semibold">Rankyfy Task</span>
            <BellButton unread={bell.unread} onClick={() => setShowBell(true)} />
            {!narrow && (
              <IconButton label="Hide sidebar" shortcut={`${MOD} B`} onClick={() => set("sidebarCollapsed", true)}>
                <PanelLeft className="size-4" strokeWidth={1.75} />
              </IconButton>
            )}
          </div>
          <div className="px-3 pb-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-300" strokeWidth={1.75} />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                placeholder="Search"
                aria-label="Search projects and people"
                className="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-14 text-[13.5px] text-ink-900 transition-colors placeholder:text-ink-300 focus:border-ink-300 focus:outline-none"
              />
              <span className="pointer-events-none absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
                <Kbd>{MOD}</Kbd>
                <Kbd>K</Kbd>
              </span>
            </div>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            <RailLabel count={projectChannels.length}>Projects</RailLabel>
            {chat.status === "loading" ? (
              <RailSkeleton />
            ) : projectChannels.length === 0 ? (
              <p className="px-2.5 py-1.5 text-[13px] text-ink-500">{term ? "No project matches" : "You are not on any project yet"}</p>
            ) : (
              projectChannels.map((c) => <RailItem key={c.key} channel={c} draft={drafts[draftKey(c)]} me={me.id} active={!narrow && open?.key === c.key} onClick={() => void select(c.key)} />)
            )}
            <RailLabel count={dmChannels.length}>Direct messages</RailLabel>
            {chat.status === "loading" ? (
              <RailSkeleton />
            ) : peopleShown.length === 0 ? (
              <p className="px-2.5 py-1.5 text-[13px] text-ink-500">{term ? "Nobody matches" : "People on your projects show here"}</p>
            ) : (
              peopleShown.map((c) => <RailItem key={c.key} channel={c} draft={drafts[draftKey(c)]} me={me.id} active={!narrow && open?.key === c.key} onClick={() => void select(c.key)} />)
            )}
            {!term && dmChannels.length > 10 && (
              <button type="button" onClick={() => setAllPeople((v) => !v)} className="mt-1 h-8 rounded-lg px-2.5 text-[13px] font-medium text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900">
                {allPeople ? "Show fewer" : `Show all ${dmChannels.length}`}
              </button>
            )}
          </nav>
          <div className="flex shrink-0 items-center gap-2.5 border-t border-line px-3 py-2.5">
            <Avatar name={myName} seed={me.id} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-ink-900">{myName}</span>
              <span className="block truncate text-[12.5px] text-ink-500">{me.email}</span>
            </span>
            <IconButton label="Settings" shortcut={`${MOD} ,`} onClick={() => setShowSettings(true)}>
              <Settings2 className="size-4" strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label="Sign out"
              onClick={async () => {
                if (await confirm("Sign out of Rankyfy Task on this computer?", "Sign out")) void signOut();
              }}
            >
              <LogOut className="size-4" strokeWidth={1.75} />
            </IconButton>
          </div>
          {!narrow && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              tabIndex={0}
              onPointerDown={startDrag}
              onDoubleClick={() => set("sidebarWidth", 288)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") set("sidebarWidth", Math.max(SIDEBAR_MIN, settings.sidebarWidth - 16));
                if (e.key === "ArrowRight") set("sidebarWidth", Math.min(SIDEBAR_MAX, settings.sidebarWidth + 16));
              }}
              className="group absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize"
            >
              <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-ink-300 group-focus-visible:bg-brand-600" />
            </div>
          )}
        </aside>
      )}

      {/* ── conversation ── */}
      {showConversation && (
        <section className="relative flex min-w-0 flex-1 bg-surface">
          <div className="flex min-w-0 flex-1 flex-col">
            {chat.status === "error" && (
              <div className="flex items-center gap-3 border-b border-line bg-[#b42318]/8 px-5 py-2 text-[13.5px] text-[#b42318] dark:text-[#ff9b8f]">
                <PlugZap className="size-4 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 flex-1">{chat.error ?? "Chat could not load"}</span>
                <button type="button" onClick={() => void chat.retry()} className="h-7 shrink-0 rounded-md border border-current/20 px-3 font-medium">
                  Try again
                </button>
              </div>
            )}
            {!open ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[13.5px] text-ink-500">
                {!narrow && settings.sidebarCollapsed && (
                  <IconButton label="Show sidebar" shortcut={`${MOD} B`} onClick={() => set("sidebarCollapsed", false)} className="absolute left-3 top-3">
                    <PanelLeft className="size-4" strokeWidth={1.75} />
                  </IconButton>
                )}
                {chat.status === "loading" ? "Loading your conversations" : "Choose a project or a person"}
              </div>
            ) : (
              <>
                <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
                  {narrow ? (
                    <IconButton label="Back to conversations" onClick={() => setListOnNarrow(true)}>
                      <ArrowLeft className="size-4" strokeWidth={1.75} />
                    </IconButton>
                  ) : (
                    settings.sidebarCollapsed && (
                      <IconButton label="Show sidebar" shortcut={`${MOD} B`} onClick={() => set("sidebarCollapsed", false)}>
                        <PanelLeft className="size-4" strokeWidth={1.75} />
                      </IconButton>
                    )
                  )}
                  <span className="ml-1 flex shrink-0">
                    {open.kind === "project" ? <Hash className="size-4 text-ink-300" strokeWidth={1.75} /> : <Avatar name={open.name} seed={open.person?.id} size="sm" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h1 className="truncate text-[15px] font-semibold leading-5 text-ink-900">{open.name}</h1>
                    <p className="truncate text-[12.5px] text-ink-500">
                      {open.kind === "project" ? (
                        <>
                          {open.members.length} {open.members.length === 1 ? "person" : "people"}
                          {open.domain && <span className="font-mono text-ink-300"> · {open.domain}</span>}
                        </>
                      ) : (
                        space.emailOf(open.person?.id ?? "") ?? "Direct message"
                      )}
                    </p>
                  </div>
                  {open.projectId && space.canOpenProject(open.projectId) && (
                    <button
                      type="button"
                      onClick={() => openExternal(`${WEB_APP}/dashboard/projects/${open.projectId}`)}
                      title="Open this project in your browser"
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13.5px] font-medium text-ink-700 transition-colors duration-150 hover:bg-ink-100 hover:text-ink-900 max-lg:hidden"
                    >
                      Open project
                      <ExternalLink className="size-3.5 text-ink-500" strokeWidth={1.75} />
                    </button>
                  )}
                  {canSummarize && open.conversationId && (
                    <button
                      type="button"
                      onClick={() => toggleSide("summary")}
                      aria-pressed={side?.kind === "summary"}
                      title="Summarize this conversation"
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13.5px] font-medium transition-colors duration-150",
                        side?.kind === "summary" ? "border-transparent bg-ink-100 text-ink-900" : "border-line-strong text-ink-800 hover:bg-ink-50",
                      )}
                    >
                      <ScrollText className="size-4 text-ink-500" strokeWidth={1.75} />
                      <span className="max-sm:hidden">Summarize</span>
                    </button>
                  )}
                  {!showList && <BellButton unread={bell.unread} onClick={() => setShowBell(true)} />}
                  <IconButton label="Details" active={side?.kind === "details"} onClick={() => toggleSide("details")}>
                    <PanelRight className="size-4" strokeWidth={1.75} />
                  </IconButton>
                </header>
                {chat.day && (
                  <div className="flex shrink-0 items-center gap-2 border-b border-line bg-ink-50 px-4 py-2 text-[13.5px] sm:px-6">
                    <CalendarDays className="size-4 text-ink-500" strokeWidth={1.75} />
                    <span className="flex-1 text-ink-700">
                      Reading <span className="font-medium text-ink-900">{dayLabel(dayDate(chat.day))}</span>
                    </span>
                    <button type="button" onClick={() => chat.setDay(null)} className="h-7 rounded-md px-2 text-[13px] font-medium text-ink-700 transition-colors hover:bg-ink-100 hover:text-ink-900">
                      Back to latest
                    </button>
                  </div>
                )}
                <MessageList
                  messages={topLevel}
                  memberCount={open.members.length}
                  loading={chat.loadingThread}
                  me={me.id}
                  people={chat.people}
                  taskById={taskById}
                  emptyText={chat.day ? "No messages on this day" : open.kind === "project" ? `No messages in ${open.name} yet. Say hello to the team` : `Start your conversation with ${open.name}`}
                  onOpenThread={(m) => setSide({ kind: "thread", root: m })}
                  onOpenTask={openTask}
                  actions={actions}
                  {...notesFor(open, null)}
                />
                <Composer
                  key={open.key}
                  draftKey={draftKey(open)}
                  project={open.kind === "project"}
                  person={open.person}
                  onOutsiders={noteOutsiders(open, null)}
                  conversationId={open.conversationId}
                  onSummary={canSummarize && open.conversationId ? () => setSide({ kind: "summary" }) : undefined}
                  members={open.members}
                  me={me.id}
                  tasks={linkable}
                  disabled={!open.conversationId}
                  linkTask={linkTask?.key === open.key ? linkTask : null}
                  placeholder={`Message ${open.kind === "project" ? `#${open.name}` : open.name}`}
                  onSend={(input) => {
                    chat.setDay(null);
                    return chat.send(input);
                  }}
                />
              </>
            )}
          </div>

          {/* ── thread, summary, edits or details ── */}
          {side?.kind === "task" ? (
            <TaskPane
              className={pane}
              task={taskById.get(side.task.id) ?? side.task}
              allTasks={tasks}
              projectName={chat.channels.find((c) => c.projectId && c.projectId === (taskById.get(side.task.id) ?? side.task).project_id)?.name}
              onOpenTask={openTask}
              people={chat.people}
              onBack={side.from ? () => setSide(side.from) : undefined}
              onClose={() => setSide(null)}
              onShare={
                open?.conversationId
                  ? (t) => {
                      setLinkTask({ task: t, key: open.key });
                      if (narrow || !wide) setSide(null);
                    }
                  : undefined
              }
            />
          ) : open && side?.kind === "edits" ? (
            <EditsPane message={chat.messages.find((m) => m.id === side.message.id) ?? side.message} onClose={() => setSide(null)} />
          ) : open && side?.kind === "summary" && open.conversationId ? (
            <SummaryPane key={`${open.conversationId}:${chat.day ?? ""}`} conversationId={open.conversationId} day={chat.day} onClose={() => setSide(null)} />
          ) : open && side?.kind === "thread" ? (
            <ThreadPane
              key={side.root.id}
              root={chat.messages.find((m) => m.id === side.root.id) ?? side.root}
              channel={open}
              local={chat.messages.filter((m) => m.parent_id === side.root.id)}
              me={me.id}
              people={chat.people}
              taskById={taskById}
              tasks={linkable}
              actions={actions}
              onOutsiders={noteOutsiders(open, side.root.id)}
              {...notesFor(open, side.root.id)}
              onClose={() => setSide(null)}
              onSend={(input) => chat.send({ ...input, parentId: side.root.id })}
              onOpenTask={openTask}
            />
          ) : open && side?.kind === "details" ? (
            <DetailsPane
              channel={open}
              tasks={channelTasks}
              me={me.id}
              onMessage={(p) => {
                setListOnNarrow(false);
                void chat.startDm(p).catch((err) => toast(err instanceof Error ? err.message : "Could not open that conversation"));
              }}
              days={chat.days}
              day={chat.day}
              onPickDay={chat.setDay}
              onClose={() => setSide(null)}
              onOpenTask={openTask}
            />
          ) : null}
        </section>
      )}

      {showBell && <NotificationsDialog bell={bell} onOpen={(n) => void openNotice(n)} onClose={() => setShowBell(false)} />}
      {showSettings && <SettingsDialog isOwner={space.isRoot} onClose={() => setShowSettings(false)} />}
    </div>
    </WorkspaceProvider>
  );
}

function RailLabel({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <p className="mb-1 mt-5 flex h-6 items-center justify-between px-2.5 text-[12.5px] font-medium text-ink-500 first:mt-1">
      {children}
      {count > 0 && <span className="font-mono text-[12px] tabular-nums text-ink-300">{count}</span>}
    </p>
  );
}

function RailSkeleton() {
  return (
    <div className="flex flex-col gap-0.5 px-2.5" aria-hidden>
      {[70, 55, 80].map((w) => (
        <div key={w} className="flex h-12 items-center gap-2.5">
          <span className="size-6 rounded-md bg-ink-100" />
          <span className="h-3 rounded bg-ink-100" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  );
}

/** What a message with only files says in the list. */
function fileNote(m: ChatMessage): string {
  const files = m.attachments ?? [];
  if (files.length === 0) return "";
  if (files.length > 1) return `${files.length} files`;
  const t = files[0].type;
  return t.startsWith("image/") ? "Photo" : t.startsWith("audio/") ? "Voice clip" : t.startsWith("video/") ? "Video clip" : files[0].name;
}

function RailItem({ channel, draft, me, active, onClick }: { channel: Channel; draft?: Draft; me: string; active: boolean; onClick: () => void }) {
  const unread = !active && channel.unread > 0;
  const unsent = !active && draft ? snippet(plainText(draft.text), 64) : null;
  const last = channel.lastMessage;
  const preview = last
    ? last.removed
      ? "Message removed"
      : `${last.author.id === me ? "You: " : channel.kind === "project" ? `${last.author.name.split(" ")[0]}: ` : ""}${last.body.trim() ? snippet(plainText(last.body), 64) : fileNote(last)}`
    : null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-12 w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors duration-150 compact:h-8",
        active ? "bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-line" : "hover:bg-ink-100",
      )}
    >
      {channel.kind === "project" ? <ProjectMark name={channel.name} active={active} /> : <Avatar name={channel.name} seed={channel.person?.id} size="sm" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[14px]", unread ? "font-semibold text-ink-900" : active ? "font-medium text-ink-900" : "text-ink-800")}>{channel.name}</span>
          {last && <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-300 compact:hidden">{listTime(last.created_at)}</span>}
        </span>
        <span className="flex items-center gap-2 compact:hidden">
          <span className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "text-ink-700" : "text-ink-500")}>
            {unsent ? <><span className="font-medium text-ink-800">Draft: </span>{unsent}</> : preview ?? (channel.domain ? <span className="font-mono text-[12px] text-ink-300">{channel.domain}</span> : <span className="text-ink-300">No messages yet</span>)}
          </span>
        </span>
      </span>
      {unsent && <Pencil className="hidden size-3.5 shrink-0 text-ink-500 compact:block" strokeWidth={1.75} aria-label="Unsent draft" />}
      {unread && (
        <span
          className={cn(
            "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[12px] font-semibold tabular-nums",
            channel.mentioned ? "bg-brand-600 text-white" : "bg-ink-900 text-surface",
          )}
          aria-label={`${channel.unread} unread${channel.mentioned ? ", mentions you" : ""}`}
        >
          {channel.mentioned ? "@" : ""}
          {channel.unread}
        </span>
      )}
    </button>
  );
}
