import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AtSign,
  Bold,
  CaseSensitive,
  Code,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Loader2,
  Mic,
  Plus,
  RotateCw,
  Search,
  Send,
  Slash,
  Smile,
  SquareCode,
  Strikethrough,
  TextQuote,
  Underline,
  Users,
  Video,
  X,
} from "lucide-react";

import { EMOJI, recentEmoji, rememberEmoji } from "../lib/emoji";
import { MAX_FILES, MAX_FILE_BYTES, clipLength, fileSize, kindOf, uploadFile, type Attachment } from "../lib/files";
import { cn } from "../lib/format";
import { MOD, isMac, useSettings } from "../lib/settings";
import type { Task } from "../lib/tasks";
import type { ChatPerson } from "../lib/chat";
import { clearDraft, getDraft, setDraft } from "../lib/drafts";
import { callsEveryone, mentioned, typedMention } from "../lib/mentions";
import { useWorkspace } from "../lib/workspace";
import { TaskPicker } from "./TaskPicker";
import { Avatar, IconButton, Kbd, useToast } from "./ui";

export interface SendInput {
  body: string;
  taskId: string | null;
  mentions: string[];
  attachments: Attachment[];
}

/** A file picked for the next message, uploading as soon as it is picked. */
interface Pending {
  id: string;
  file: File;
  duration?: number;
  /** A local picture of it, for images. */
  preview: string | null;
  status: "uploading" | "done" | "failed";
  attachment?: Attachment;
}

/** A /command being typed as the whole message, if any. */
const typedCommand = (text: string) => /^\/(\w*)$/.exec(text)?.[1] ?? null;

const SHRUG = "¯\\_(ツ)_/¯";
const MAX_CLIP_SECONDS = 5 * 60;
const FORMAT_KEY = "rankyfy:desktop:format-bar";
const stamp = () => new Date().toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).replace(/[/:]/g, ".");

type Option = { kind: "everyone" } | { kind: "person"; person: ChatPerson; inChat: boolean };
type Command = { name: string; hint: string; run: () => void };

export function Composer({ conversationId, members, me, tasks, placeholder, onSend, onSummary, onOutsiders, compact, disabled, linkTask, draftKey, project, person }: {
  /** Where files go. Without it, files cannot be attached. */
  conversationId?: string | null;
  /** Who can be mentioned: the people in this conversation. */
  members: ChatPerson[];
  me: string;
  /** Tasks that can be linked. */
  tasks: Task[];
  placeholder: string;
  onSend: (input: SendInput) => Promise<unknown>;
  /** Opens the conversation's summary, for /summary. */
  onSummary?: () => void;
  /** Called once a message that names people outside this chat is sent: they do not see it. */
  onOutsiders?: (people: ChatPerson[]) => void;
  compact?: boolean;
  disabled?: boolean;
  /** Where the unsent text is kept. */
  draftKey: string;
  /** A project's chat, where @everyone calls all its people. */
  project?: boolean;
  /** The other person of a direct message. */
  person?: ChatPerson | null;
  /** A task chosen elsewhere to attach to the next message. Pass a new object to attach it again. */
  linkTask?: { task: Task } | null;
}) {
  const toast = useToast();
  const { settings } = useSettings();
  const modSend = settings.sendWith === "mod-enter";
  const { roster } = useWorkspace();
  const [draft] = useState(() => getDraft(me, draftKey));
  const [text, setText] = useState(draft?.text ?? "");
  const [task, setTaskNow] = useState<Task | null>(() => tasks.find((t) => t.id === draft?.taskId) ?? null);
  /** The draft's task, while the task list is still on its way. */
  const awaited = useRef(task ? null : (draft?.taskId ?? null));
  const setTask = useCallback((next: Task | null | ((now: Task | null) => Task | null)) => {
    awaited.current = null;
    setTaskNow(next);
  }, []);
  useEffect(() => {
    const found = awaited.current && tasks.find((t) => t.id === awaited.current);
    if (found) setTask(found);
  }, [tasks, setTask]);

  /* ── the draft: kept a moment after typing stops, and at once on leaving ── */
  const latest = useRef({ text, taskId: null as string | null });
  latest.current = { text, taskId: task?.id ?? awaited.current };
  useEffect(() => {
    const t = window.setTimeout(() => setDraft(me, draftKey, latest.current), 300);
    return () => window.clearTimeout(t);
  }, [text, task, me, draftKey]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const keep = () => setDraft(me, draftKey, latest.current);
    window.addEventListener("pagehide", keep);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [me, draftKey]);
  const [files, setFiles] = useState<Pending[]>([]);
  const [picking, setPicking] = useState(false);
  const [popup, setPopup] = useState<"emoji" | null>(null);
  const [recording, setRecording] = useState<"audio" | "video" | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showFormat, setShowFormat] = useState(() => {
    try {
      return (localStorage.getItem(FORMAT_KEY) ?? (compact ? "0" : "1")) === "1";
    } catch {
      return !compact;
    }
  });
  const [pick, setPick] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!linkTask) return;
    setTask(linkTask.task);
    ref.current?.focus();
  }, [linkTask, setTask]);

  const toggleFormat = () =>
    setShowFormat((v) => {
      try {
        localStorage.setItem(FORMAT_KEY, v ? "0" : "1");
      } catch {
        /* storage blocked */
      }
      return !v;
    });

  /* ── editing the text where the cursor is, so undo still works ── */
  /** Where the cursor goes once React has put new text in the box. */
  const nextSelection = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const at = nextSelection.current;
    if (at && ref.current) ref.current.setSelectionRange(at[0], at[1]);
    nextSelection.current = null;
  }, [text]);

  const replace = useCallback((from: number, to: number, insert: string, selStart: number, selEnd = selStart) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(from, to);
    // insertText keeps the change in the box's undo history.
    if (insert !== "" && document.execCommand("insertText", false, insert)) {
      el.setSelectionRange(selStart, selEnd);
      return;
    }
    const v = el.value;
    nextSelection.current = [selStart, selEnd];
    setText(v.slice(0, from) + insert + v.slice(to));
  }, []);

  const wrap = (open: string, close = open) => {
    const el = ref.current;
    if (!el) return;
    const v = el.value;
    const s = el.selectionStart;
    const e = el.selectionEnd;
    const sel = v.slice(s, e);
    if (v.slice(s - open.length, s) === open && v.slice(e, e + close.length) === close) {
      replace(s - open.length, e + close.length, sel, s - open.length, e - open.length);
      return;
    }
    if (sel.length > open.length + close.length && sel.startsWith(open) && sel.endsWith(close)) {
      const inner = sel.slice(open.length, sel.length - close.length);
      replace(s, e, inner, s, s + inner.length);
      return;
    }
    replace(s, e, open + sel + close, s + open.length, e + open.length);
  };

  const prefixLines = (kind: "bullet" | "number" | "quote") => {
    const el = ref.current;
    if (!el) return;
    const v = el.value;
    const from = v.lastIndexOf("\n", el.selectionStart - 1) + 1;
    let to = v.indexOf("\n", el.selectionEnd);
    if (to < 0) to = v.length;
    const lines = v.slice(from, to).split("\n");
    const mark = kind === "bullet" ? /^[-*•]\s/ : kind === "number" ? /^\d+[.)]\s/ : /^>\s?/;
    const all = lines.every((l) => mark.test(l));
    const next = lines
      .map((l, i) => (all ? l.replace(mark, "") : `${kind === "bullet" ? "- " : kind === "number" ? `${i + 1}. ` : "> "}${l.replace(/^([-*•]|\d+[.)]|>)\s?/, "")}`))
      .join("\n");
    replace(from, to, next, from + next.length);
  };

  const codeBlock = () => {
    const el = ref.current;
    if (!el) return;
    const v = el.value;
    const s = el.selectionStart;
    const e = el.selectionEnd;
    const sel = v.slice(s, e);
    const before = s > 0 && v[s - 1] !== "\n" ? "\n" : "";
    const insert = `${before}\`\`\`\n${sel}\n\`\`\``;
    const at = s + before.length + 4;
    replace(s, e, insert, at, at + sel.length);
  };

  const link = () => {
    const el = ref.current;
    if (!el) return;
    const v = el.value;
    const s = el.selectionStart;
    const e = el.selectionEnd;
    const sel = v.slice(s, e).trim();
    if (/^https?:\/\/\S+$/.test(sel)) {
      replace(s, e, `[](${sel})`, s + 1);
    } else {
      const label = sel || "text";
      const url = "https://";
      const at = s + label.length + 3;
      replace(s, e, `[${label}](${url})`, sel ? at : s + 1, sel ? at + url.length : s + 1 + label.length);
    }
  };

  const insertAtCursor = (insert: string) => {
    const el = ref.current;
    if (!el) return;
    const s = el.selectionStart;
    replace(s, el.selectionEnd, insert, s + insert.length);
  };

  /* ── mentions and /commands ── */
  const others = useMemo(() => members.filter((p) => p.id !== me).sort((a, b) => a.name.localeCompare(b.name)), [members, me]);
  const inChat = useMemo(() => new Set(members.map((p) => p.id)), [members]);
  const outsiders = useMemo(() => roster.filter((p) => p.id !== me && p.name && !inChat.has(p.id)).sort((a, b) => a.name.localeCompare(b.name)), [roster, inChat, me]);
  /** Those picked from the list, to tell apart people with the same name. */
  const chosen = useRef(new Set<string>());
  const [naming, setNaming] = useState<{ start: number; query: string } | null>(null);
  const track = (el: HTMLTextAreaElement) => setNaming(el.selectionStart === el.selectionEnd ? typedMention(el.value, el.selectionStart) : null);
  const suggestions = useMemo<Option[]>(() => {
    if (!naming) return [];
    const term = naming.query.toLowerCase();
    const hit = (p: ChatPerson) => p.name.toLowerCase().includes(term);
    return [
      ...(project && "everyone".startsWith(term) ? [{ kind: "everyone" as const }] : []),
      ...others.filter(hit).slice(0, 12).map((p) => ({ kind: "person" as const, person: p, inChat: true })),
      ...outsiders.filter(hit).slice(0, 8).map((p) => ({ kind: "person" as const, person: p, inChat: false })),
    ];
  }, [others, outsiders, naming, project]);

  const commands: Command[] = [
    { name: "task", hint: "Link a task to this message", run: () => setPicking(true) },
    ...(onSummary ? [{ name: "summary", hint: "Summarize this conversation", run: onSummary }] : []),
    ...(conversationId
      ? [
          { name: "upload", hint: "Attach files", run: () => fileInput.current?.click() },
          { name: "voice", hint: "Record a voice clip", run: () => setRecording("audio") },
          { name: "video", hint: "Record a video clip", run: () => setRecording("video") },
        ]
      : []),
    { name: "code", hint: "Start a code block", run: () => requestAnimationFrame(codeBlock) },
    { name: "quote", hint: "Start a quote", run: () => requestAnimationFrame(() => insertAtCursor("> ")) },
    { name: "shrug", hint: `Add ${SHRUG}`, run: () => requestAnimationFrame(() => insertAtCursor(`${SHRUG} `)) },
  ];
  const typedCmd = typedCommand(text);
  const commandHits = typedCmd === null ? [] : commands.filter((c) => c.name.startsWith(typedCmd.toLowerCase()));
  const showCommands = commandHits.length > 0;
  const showMentions = !showCommands && !!naming && suggestions.length > 0;
  const menuSize = showCommands ? commandHits.length : showMentions ? suggestions.length : 0;
  useEffect(() => setPick(0), [naming?.query, typedCmd]);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [pick]);

  function runCommand(c: Command) {
    setText("");
    setPopup(null);
    ref.current?.focus();
    c.run();
  }

  function mention(o: Option) {
    const el = ref.current;
    if (!el || !naming) return;
    if (o.kind === "person") chosen.current.add(o.person.id);
    const insert = `@${o.kind === "everyone" ? "everyone" : o.person.name} `;
    replace(naming.start, el.selectionStart, insert, naming.start + insert.length);
    setNaming(null);
  }

  /** The @ button: starts a mention at the cursor, as typing it would. */
  function startMention() {
    const el = ref.current;
    if (!el) return;
    const at = el.selectionStart;
    const insert = at > 0 && !/\s/.test(el.value[at - 1]) ? " @" : "@";
    insertAtCursor(insert);
    setPopup(null);
    setNaming({ start: at + insert.length - 1, query: "" });
  }

  /* ── files ── */
  const upload = useCallback(
    (item: Pending) => {
      if (!conversationId) return;
      uploadFile(conversationId, item.file, item.duration)
        .then((attachment) => setFiles((list) => list.map((f) => (f.id === item.id ? { ...f, status: "done", attachment } : f))))
        .catch(() => setFiles((list) => list.map((f) => (f.id === item.id ? { ...f, status: "failed" } : f))));
    },
    [conversationId],
  );

  const addFiles = useCallback(
    (picked: File[], duration?: number) => {
      if (picked.length === 0) return;
      if (!conversationId) {
        toast("Files can be sent once the conversation has started");
        return;
      }
      const tooBig = picked.filter((f) => f.size > MAX_FILE_BYTES);
      if (tooBig.length) toast(`${tooBig[0].name} is over 100 MB`);
      const ok = picked.filter((f) => f.size > 0 && f.size <= MAX_FILE_BYTES);
      setFiles((list) => {
        const room = MAX_FILES - list.length;
        if (ok.length > room) toast(`Up to ${MAX_FILES} files can go in one message`);
        const added = ok.slice(0, Math.max(0, room)).map<Pending>((file) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          duration,
          preview: kindOf(file) === "image" ? URL.createObjectURL(file) : null,
          status: "uploading",
        }));
        added.forEach(upload);
        return [...list, ...added];
      });
      ref.current?.focus();
    },
    [conversationId, toast, upload],
  );

  const removeFile = (id: string) =>
    setFiles((list) => {
      const gone = list.find((f) => f.id === id);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((f) => f.id !== id);
    });

  const retry = (item: Pending) => {
    setFiles((list) => list.map((f) => (f.id === item.id ? { ...f, status: "uploading" } : f)));
    upload(item);
  };

  const uploading = files.some((f) => f.status === "uploading");
  const failed = files.some((f) => f.status === "failed");
  const ready = files.filter((f) => f.status === "done" && f.attachment).map((f) => f.attachment!);
  const canSend = !disabled && !uploading && !failed && (!!text.trim() || ready.length > 0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  async function submit() {
    if (!canSend) {
      if (uploading) toast("Files are still uploading");
      else if (failed) toast("Remove or retry the files that did not upload");
      return;
    }
    const body = text.trim();
    const named = mentioned(body, [...others, ...outsiders], chosen.current, inChat);
    const everyone = project && callsEveryone(body) ? others.map((p) => p.id) : [];
    const mentions = [...new Set([...named.filter((p) => inChat.has(p.id)).map((p) => p.id), ...everyone])];
    const missed = named.filter((p) => !inChat.has(p.id));
    // The box clears at once and the message shows as sending; it comes back if it fails.
    const keptTask = task;
    const keptFiles = files;
    setText("");
    setTask(null);
    setFiles([]);
    setNaming(null);
    latest.current = { text: "", taskId: null };
    clearDraft(me, draftKey);
    try {
      await onSend({ body, taskId: keptTask?.id ?? null, mentions, attachments: ready });
      chosen.current.clear();
      if (missed.length > 0) onOutsiders?.(missed);
    } catch (err) {
      // They went to another chat meanwhile: the text waits here as a draft.
      if (!mounted.current && !getDraft(me, draftKey)) setDraft(me, draftKey, { text: body, taskId: keptTask?.id ?? null });
      setText((now) => now || body);
      setTask((now) => now ?? keptTask);
      setFiles((now) => (now.length ? now : keptFiles));
      toast(err instanceof Error && err.message ? `Not sent: ${err.message}` : "The message could not be sent");
    } finally {
      if (mounted.current) ref.current?.focus();
    }
  }

  /** A new line on a list or quote line carries it on, like a document; on an empty item it ends the list. */
  function continueList(): boolean {
    const el = ref.current;
    if (!el || el.selectionStart !== el.selectionEnd) return false;
    const v = el.value;
    const at = el.selectionStart;
    const from = v.lastIndexOf("\n", at - 1) + 1;
    const m = /^(\s*)([-*•]|\d{1,4}[.)]|>)(\s+)(.*)$/.exec(v.slice(from, at));
    if (!m) return false;
    if (!m[4].trim()) {
      replace(from, at, "", from);
      return true;
    }
    const number = /^(\d+)([.)])$/.exec(m[2]);
    const next = number ? `${Number(number[1]) + 1}${number[2]}` : m[2];
    const insert = `\n${m[1]}${next}${m[3]}`;
    replace(at, at, insert, at + insert.length);
    return true;
  }

  const formats: Array<{ label: string; keys: string; icon: ReactNode; run: () => void } | "|"> = [
    { label: "Bold", keys: `${MOD}+B`, icon: <Bold />, run: () => wrap("**") },
    { label: "Italic", keys: `${MOD}+I`, icon: <Italic />, run: () => wrap("_") },
    { label: "Underline", keys: `${MOD}+U`, icon: <Underline />, run: () => wrap("++") },
    { label: "Strikethrough", keys: `${MOD}+Shift+X`, icon: <Strikethrough />, run: () => wrap("~~") },
    "|",
    { label: "Link", keys: `${MOD}+K`, icon: <Link2 />, run: link },
    "|",
    { label: "Numbered list", keys: `${MOD}+Shift+7`, icon: <ListOrdered />, run: () => prefixLines("number") },
    { label: "Bulleted list", keys: `${MOD}+Shift+8`, icon: <List />, run: () => prefixLines("bullet") },
    { label: "Quote", keys: `${MOD}+Shift+9`, icon: <TextQuote />, run: () => prefixLines("quote") },
    "|",
    { label: "Code", keys: `${MOD}+E`, icon: <Code />, run: () => wrap("`") },
    { label: "Code block", keys: `${MOD}+Shift+E`, icon: <SquareCode />, run: codeBlock },
  ];
  const busy = disabled || !!recording;

  return (
    <div className={cn("shrink-0", compact ? "border-t border-line p-3" : "px-4 pb-4 pt-2 sm:px-6")}>
      <div
        onDragOver={(e) => {
          if (busy || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragging(false);
          addFiles([...e.dataTransfer.files]);
        }}
        className={cn(
          "relative mx-auto max-w-[880px] rounded-xl border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors focus-within:border-ink-300 focus-within:ring-4 focus-within:ring-ink-900/5",
          disabled ? "border-line bg-ink-50" : "border-line-strong",
          dragging && "border-brand-600 ring-4 ring-brand-600/10",
        )}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-surface/90 text-[14px] font-medium text-ink-900">
            Drop to attach
          </div>
        )}

        {menuSize > 0 && (
          <div ref={menu} className="animate-enter absolute bottom-full left-2 z-20 mb-2 max-h-72 w-80 max-w-[calc(100%-16px)] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-[0_8px_24px_rgba(0,0,0,0.14)]" role="listbox">
            {showCommands
              ? commandHits.map((c, i) => (
                  <button
                    key={c.name}
                    type="button"
                    role="option"
                    aria-selected={i === pick}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => runCommand(c)}
                    className={cn("flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left", i === pick ? "bg-ink-100" : "hover:bg-ink-50")}
                  >
                    <span className="font-mono text-[13px] font-medium text-ink-900">/{c.name}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink-500">{c.hint}</span>
                  </button>
                ))
              : suggestions.map((o, i) => (
                  <button
                    key={o.kind === "everyone" ? "everyone" : o.person.id}
                    type="button"
                    role="option"
                    aria-selected={i === pick}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => mention(o)}
                    className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px]", i === pick ? "bg-ink-100" : "hover:bg-ink-50")}
                  >
                    {o.kind === "everyone" ? (
                      <>
                        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink-700">
                          <Users className="size-3.5" strokeWidth={1.75} />
                        </span>
                        <span>everyone</span>
                        <span className="ml-auto truncate text-[12.5px] text-ink-500">All {others.length} here</span>
                      </>
                    ) : (
                      <>
                        <Avatar name={o.person.name} seed={o.person.id} size="sm" />
                        <span className="truncate">{o.person.name}</span>
                        {!o.inChat && <span className="ml-auto shrink-0 text-[12.5px] text-ink-500">Not in this chat</span>}
                      </>
                    )}
                  </button>
                ))}
          </div>
        )}

        {popup === "emoji" && (
          <EmojiPicker
            onClose={() => setPopup(null)}
            onPick={(emoji) => {
              rememberEmoji(emoji);
              setPopup(null);
              insertAtCursor(emoji);
            }}
          />
        )}

        {showFormat && !recording && (
          <div className="flex items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1 [scrollbar-width:none]" role="toolbar" aria-label="Formatting">
            {formats.map((f, i) =>
              f === "|" ? (
                <span key={i} className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
              ) : (
                <FormatButton key={f.label} label={`${f.label} (${f.keys})`} disabled={disabled} onClick={f.run}>
                  {f.icon}
                </FormatButton>
              ),
            )}
          </div>
        )}

        {task && (
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <ListChecks className="size-4 text-ink-500" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{task.name}</span>
            <button type="button" onClick={() => setTask(null)} aria-label="Remove task" className="text-ink-500 hover:text-ink-900">
              <X className="size-4" />
            </button>
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((f) => (
              <FileChip key={f.id} item={f} onRemove={() => removeFile(f.id)} onRetry={() => retry(f)} />
            ))}
          </div>
        )}

        {recording ? (
          <Recorder
            kind={recording}
            onCancel={() => {
              setRecording(null);
              requestAnimationFrame(() => ref.current?.focus());
            }}
            onDone={(file, seconds) => {
              setRecording(null);
              addFiles([file], seconds);
            }}
            onError={(message) => {
              setRecording(null);
              toast(message);
            }}
          />
        ) : (
          <textarea
            ref={ref}
            rows={1}
            value={text}
            disabled={disabled}
            onChange={(e) => {
              setText(e.target.value);
              track(e.target);
            }}
            onClick={(e) => track(e.currentTarget)}
            onKeyUp={(e) => ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) && track(e.currentTarget)}
            onBlur={() => setNaming(null)}
            onPaste={(e) => {
              const pasted = [...e.clipboardData.files];
              if (pasted.length === 0) return;
              e.preventDefault();
              addFiles(pasted.map((f) => (/^image\.\w+$/.test(f.name) ? new File([f], `Pasted image ${stamp()}.${f.name.split(".").pop()}`, { type: f.type }) : f)));
            }}
            onKeyDown={(e) => {
              if (menuSize > 0) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setPick((n) => (n + (e.key === "ArrowDown" ? 1 : -1) + menuSize) % menuSize);
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                  e.preventDefault();
                  if (showCommands) runCommand(commandHits[pick] ?? commandHits[0]);
                  else mention(suggestions[pick] ?? suggestions[0]);
                  return;
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  if (showCommands) setText("");
                  setNaming(null);
                  return;
                }
              }
              if ((isMac ? e.metaKey : e.ctrlKey) && !e.altKey) {
                const key = e.key.toLowerCase();
                const shift = e.shiftKey;
                const shortcut =
                  !shift && key === "b" ? () => wrap("**")
                  : !shift && key === "i" ? () => wrap("_")
                  : !shift && key === "u" ? () => wrap("++")
                  : !shift && key === "k" ? link
                  : !shift && key === "e" ? () => wrap("`")
                  : shift && key === "e" ? codeBlock
                  : shift && key === "x" ? () => wrap("~~")
                  : shift && e.code === "Digit7" ? () => prefixLines("number")
                  : shift && e.code === "Digit8" ? () => prefixLines("bullet")
                  : shift && e.code === "Digit9" ? () => prefixLines("quote")
                  : null;
                if (shortcut) {
                  // In the box these keys format; the app's own Ctrl+K and Ctrl+B work outside it.
                  e.preventDefault();
                  e.stopPropagation();
                  shortcut();
                  return;
                }
              }
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              const anyMod = e.ctrlKey || e.metaKey;
              if (modSend ? anyMod : !e.shiftKey && !anyMod) {
                e.preventDefault();
                void submit();
              } else if (!anyMod && continueList()) {
                e.preventDefault();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="block max-h-[240px] w-full resize-none bg-transparent px-4 pt-3 text-[14.5px] leading-[22px] text-ink-900 placeholder:text-ink-300 focus:outline-none disabled:cursor-not-allowed"
          />
        )}

        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />

        <div className="flex items-center gap-0.5 px-2 pb-2 pt-1">
          <IconButton label="Attach files" disabled={busy || !conversationId} onClick={() => fileInput.current?.click()}>
            <Plus className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton label={showFormat ? "Hide formatting" : "Show formatting"} active={showFormat} disabled={busy} onClick={toggleFormat}>
            <CaseSensitive className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton label="Emoji" active={popup === "emoji"} disabled={busy} onClick={() => setPopup((p) => (p === "emoji" ? null : "emoji"))}>
            <Smile className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton
            label="Mention someone"
            disabled={busy}
            active={showMentions}
            onClick={startMention}
          >
            <AtSign className="size-4" strokeWidth={1.75} />
          </IconButton>
          <span className="mx-1 h-4 w-px bg-line-strong" />
          <IconButton label="Record a video clip" disabled={busy || !conversationId} onClick={() => setRecording("video")}>
            <Video className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton label="Record a voice clip" disabled={busy || !conversationId} onClick={() => setRecording("audio")}>
            <Mic className="size-4" strokeWidth={1.75} />
          </IconButton>
          <span className="mx-1 h-4 w-px bg-line-strong" />
          <IconButton
            label="Commands"
            disabled={busy}
            onClick={() => {
              if (!text) setText("/");
              ref.current?.focus();
            }}
          >
            <Slash className="size-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton label="Link a task" disabled={busy || tasks.length === 0} onClick={() => setPicking(true)}>
            <ListChecks className="size-4" strokeWidth={1.75} />
          </IconButton>
          {!compact && (
            <span className="ml-auto hidden items-center gap-1 text-[12px] text-ink-300 lg:inline-flex">
              {modSend ? <><Kbd>{MOD}</Kbd><Kbd>Enter</Kbd> to send</> : <><Kbd>Enter</Kbd> to send · <Kbd>Shift</Kbd><Kbd>Enter</Kbd> new line</>}
            </span>
          )}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSend}
            aria-label={uploading ? "Uploading" : "Send"}
            title={uploading ? "Files are still uploading" : "Send"}
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-lg bg-brand-600 text-white transition-[background-color,opacity,transform] duration-150 hover:bg-brand-700 active:scale-95 disabled:bg-ink-100 disabled:text-ink-300 dark:hover:bg-[#e85424]",
              compact ? "ml-auto" : "ml-3 max-lg:ml-auto",
            )}
          >
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" strokeWidth={1.75} />}
          </button>
        </div>
      </div>
      {picking && (
        <TaskPicker
          tasks={tasks}
          me={me}
          person={person}
          onClose={() => {
            setPicking(false);
            ref.current?.focus();
          }}
          onPick={(t) => {
            setTask(t);
            setPicking(false);
            ref.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function FormatButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      // Keeps the cursor and the selection in the text box.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900 disabled:opacity-40 [&>svg]:size-[15px] [&>svg]:stroke-[1.75]"
    >
      {children}
    </button>
  );
}

function FileChip({ item, onRemove, onRetry }: { item: Pending; onRemove: () => void; onRetry: () => void }) {
  const kind = kindOf(item.file);
  const busy = item.status === "uploading";
  const bad = item.status === "failed";
  const remove = (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remove ${item.file.name}`}
      className="absolute -right-1.5 -top-1.5 z-10 flex size-5 items-center justify-center rounded-full border border-line bg-surface text-ink-500 shadow-sm transition-colors hover:text-ink-900"
    >
      <X className="size-3" strokeWidth={2} />
    </button>
  );
  if (item.preview) {
    return (
      <div className={cn("relative size-16 rounded-lg border", bad ? "border-red-500" : "border-line")} title={item.file.name}>
        <img src={item.preview} alt={item.file.name} className="size-full rounded-[7px] object-cover" />
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center rounded-[7px] bg-black/35">
            <Loader2 className="size-4 animate-spin text-white" />
          </span>
        )}
        {bad && (
          <button type="button" onClick={onRetry} className="absolute inset-0 flex items-center justify-center rounded-[7px] bg-black/45 text-white" aria-label="Retry upload">
            <RotateCw className="size-4" />
          </button>
        )}
        {remove}
      </div>
    );
  }
  const ext = /\.([a-z0-9]{1,4})$/i.exec(item.file.name)?.[1]?.toUpperCase() ?? "FILE";
  return (
    <div className={cn("relative flex h-16 w-56 items-center gap-2.5 rounded-lg border px-2.5", bad ? "border-red-500" : "border-line")}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-ink-100 text-ink-700">
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : kind === "audio" ? (
          <Mic className="size-4" strokeWidth={1.75} />
        ) : kind === "video" ? (
          <Video className="size-4" strokeWidth={1.75} />
        ) : (
          <span className="font-mono text-[10px] font-medium">{ext}</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink-900">{item.file.name}</span>
        <span className="block font-mono text-[11.5px] tabular-nums text-ink-500">
          {bad ? (
            <button type="button" onClick={onRetry} className="font-sans font-medium text-red-600 hover:underline">
              Upload failed, retry
            </button>
          ) : busy ? (
            "Uploading"
          ) : (
            `${fileSize(item.file.size)}${item.duration ? ` · ${clipLength(item.duration)}` : ""}`
          )}
        </span>
      </span>
      {remove}
    </div>
  );
}

function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // After the click that opened it.
    const t = window.setTimeout(() => window.addEventListener("mousedown", away));
    window.addEventListener("keydown", esc);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const term = query.trim().toLowerCase();
  const recent = recentEmoji();
  const groups = term
    ? [{ group: "Results", items: EMOJI.flatMap((g) => g.items).filter(([, words]) => words.includes(term)) }]
    : [...(recent.length ? [{ group: "Recent", items: recent.map((e) => [e, ""] as [string, string]) }] : []), ...EMOJI];
  return (
    <div ref={box} className="animate-enter absolute bottom-full left-2 z-30 mb-2 flex max-h-80 w-[312px] flex-col rounded-xl border border-line bg-surface shadow-[0_8px_24px_rgba(0,0,0,0.14)]">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Search className="size-4 text-ink-300" strokeWidth={1.75} />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            const first = groups[0]?.items[0];
            if (e.key === "Enter" && first) {
              e.preventDefault();
              onPick(first[0]);
            }
          }}
          placeholder="Find emoji"
          className="h-7 min-w-0 flex-1 bg-transparent text-[13.5px] text-ink-900 placeholder:text-ink-300 focus:outline-none"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.every((g) => g.items.length === 0) && <p className="p-3 text-center text-[13px] text-ink-500">No emoji found</p>}
        {groups.map(
          (g) =>
            g.items.length > 0 && (
              <div key={g.group} className="mb-1">
                <p className="px-1 pb-1 pt-1.5 text-[12px] font-medium text-ink-500">{g.group}</p>
                <div className="grid grid-cols-8">
                  {g.items.map(([emoji, words]) => (
                    <button
                      key={g.group + emoji}
                      type="button"
                      title={words.split(" ")[0] || undefined}
                      onClick={() => onPick(emoji)}
                      className="flex size-9 items-center justify-center rounded-md text-[20px] leading-none transition-colors hover:bg-ink-100"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ),
        )}
      </div>
    </div>
  );
}

function pickType(kind: "audio" | "video"): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const options =
    kind === "audio"
      ? ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"]
      : ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4", "video/webm"];
  return options.find((t) => MediaRecorder.isTypeSupported(t));
}

/** Records a voice or video clip from this computer's microphone and camera. */
function Recorder({ kind, onDone, onCancel, onError }: {
  kind: "audio" | "video";
  onDone: (file: File, seconds: number) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [live, setLive] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const handlers = useRef({ onDone, onError });
  handlers.current = { onDone, onError };

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    const chunks: Blob[] = [];
    let started = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new DOMException("", "NotSupportedError");
        stream = await navigator.mediaDevices.getUserMedia(
          kind === "video" ? { audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 } } } : { audio: true },
        );
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (video.current) video.current.srcObject = stream;
        const type = pickType(kind);
        const rec = new MediaRecorder(stream, {
          ...(type ? { mimeType: type } : {}),
          ...(kind === "video" ? { videoBitsPerSecond: 1_500_000 } : { audioBitsPerSecond: 64_000 }),
        });
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        rec.onstop = () => {
          stream?.getTracks().forEach((t) => t.stop());
          if (!keep.current || chunks.length === 0) return;
          const mime = (rec.mimeType || type || `${kind}/webm`).split(";")[0];
          const sub = mime.split("/")[1];
          const ext = sub === "mp4" ? (kind === "audio" ? "m4a" : "mp4") : sub;
          const name = `${kind === "video" ? "Video clip" : "Voice clip"} ${stamp()}.${ext}`;
          handlers.current.onDone(new File(chunks, name, { type: mime }), (Date.now() - started) / 1000);
        };
        rec.start(1000);
        started = Date.now();
        recorder.current = rec;
        setLive(true);
      } catch (err) {
        if (!alive) return;
        const name = err instanceof DOMException ? err.name : "";
        const device = kind === "video" ? "camera and microphone" : "microphone";
        handlers.current.onError(
          name === "NotAllowedError" || name === "SecurityError"
            ? `Allow the ${device} for Rankyfy Task in your system settings`
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? `No ${device} found`
              : "Recording is not available on this computer",
        );
      }
    })();
    return () => {
      alive = false;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [kind]);

  const stop = useCallback(() => {
    keep.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [live]);
  useEffect(() => {
    if (seconds >= MAX_CLIP_SECONDS) stop();
  }, [seconds, stop]);

  return (
    <div className="px-3 pt-3">
      {kind === "video" && (
        <video ref={video} autoPlay muted playsInline className="mb-2 aspect-video w-full max-w-[320px] -scale-x-100 rounded-lg border border-line bg-black object-cover" />
      )}
      <div className="flex h-10 items-center gap-3 rounded-lg bg-ink-50 px-3">
        <span className={cn("size-2.5 shrink-0 rounded-full", live ? "animate-pulse bg-red-500" : "bg-ink-300")} />
        <span className="text-[13.5px] text-ink-800">{live ? (kind === "video" ? "Recording video" : "Recording voice") : "Starting"}</span>
        <span className="font-mono text-[13px] tabular-nums text-ink-500">
          {clipLength(seconds)} / {clipLength(MAX_CLIP_SECONDS)}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={onCancel} className="h-7 rounded-md px-2.5 text-[13px] font-medium text-ink-700 transition-colors hover:bg-ink-100">
            Cancel
          </button>
          <button
            type="button"
            disabled={!live}
            onClick={stop}
            className="h-7 rounded-md bg-ink-900 px-3 text-[13px] font-medium text-surface transition-colors hover:bg-ink-800 disabled:opacity-50"
          >
            Stop and attach
          </button>
        </span>
      </div>
    </div>
  );
}
