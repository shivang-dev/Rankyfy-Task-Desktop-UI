import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import {
  deleteMessage,
  editMessage,
  hideMessage,
  listConversations,
  listDays,
  listMessages,
  markRead,
  openDirect,
  sendMessage,
  type ChatDay,
  type ChatMessage,
  type ChatPerson,
  type Conversation,
} from "./chat";
import type { Attachment } from "./files";

export type ChatStatus = "loading" | "ready" | "error";

export interface Channel {
  /** The conversation id, or dm:<userId> before a DM is opened. */
  key: string;
  conversationId: string | null;
  kind: "project" | "direct";
  name: string;
  projectId: string | null;
  domain: string | null;
  /** The other person, for a DM. */
  person: ChatPerson | null;
  members: ChatPerson[];
  unread: number;
  mentioned: boolean;
  muted: boolean;
  lastMessage: ChatMessage | null;
  updatedAt: number;
}

const LIST_POLL_MS = 10_000;
const THREAD_POLL_MS = 4_000;

const visible = () => document.visibilityState === "visible";
/** Whether this person is looking at the app, not just leaving it open behind another one. */
const looking = () => visible() && document.hasFocus();

function useLooking() {
  const [now, setNow] = useState(looking);
  useEffect(() => {
    const update = () => setNow(looking());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}

/** Chat state: the conversation list, the open conversation, and what can be done in it. */
export function useChat(me: { id: string; name: string }) {
  const [status, setStatus] = useState<ChatStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Map<string, ChatMessage[]>>(new Map());
  const [extraDms, setExtraDms] = useState<ChatPerson[]>([]);

  /* ── conversation list ── */
  const listBusy = useRef(false);
  const loadList = useCallback(async () => {
    if (listBusy.current) return;
    listBusy.current = true;
    try {
      setConversations(await listConversations());
      setStatus("ready");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chat could not load.");
      setStatus((now) => (now === "ready" ? "ready" : "error"));
    } finally {
      listBusy.current = false;
    }
  }, []);

  useEffect(() => {
    void loadList();
    // The app ticks even while its window is hidden, so alerts keep coming.
    const ticks = isTauri() ? listen("tick", () => void loadList()) : null;
    const t = ticks ? undefined : window.setInterval(() => visible() && void loadList(), LIST_POLL_MS);
    const onFocus = () => void loadList();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(t);
      void ticks?.then((stop) => stop());
      window.removeEventListener("focus", onFocus);
    };
  }, [loadList]);

  /** Everyone this person shares a conversation with. */
  const people = useMemo(() => {
    const byId = new Map<string, ChatPerson>();
    for (const c of conversations) for (const p of c.members ?? []) byId.set(p.id, p);
    for (const p of extraDms) if (!byId.has(p.id)) byId.set(p.id, p);
    return byId;
  }, [conversations, extraDms]);

  /* ── channels: projects first, then people ── */
  const channels = useMemo<Channel[]>(() => {
    const out: Channel[] = [];
    const dmWith = new Set<string>();
    for (const c of conversations) {
      const members = c.members ?? c.member_ids.map((id) => people.get(id) ?? { id, name: "Unknown user" });
      const base = {
        key: c.id,
        conversationId: c.id,
        members,
        unread: c.unread_count,
        mentioned: c.mentioned,
        muted: c.muted,
        lastMessage: c.last_message,
        updatedAt: new Date(c.updated_at).getTime(),
      };
      if (c.kind === "project") {
        out.push({ ...base, kind: "project", name: c.project_name || "Project", projectId: c.project_id, domain: c.project_domain ?? null, person: null });
      } else {
        const other = members.find((p) => p.id !== me.id) ?? members[0];
        if (!other) continue;
        dmWith.add(other.id);
        out.push({ ...base, kind: "direct", name: other.name, projectId: null, domain: null, person: other });
      }
    }
    // Anyone on a shared project can be messaged, even before a DM exists.
    for (const p of people.values()) {
      if (p.id === me.id || dmWith.has(p.id)) continue;
      out.push({
        key: `dm:${p.id}`,
        conversationId: null,
        kind: "direct",
        name: p.name,
        projectId: null,
        domain: null,
        person: p,
        members: [p, { id: me.id, name: me.name }],
        unread: 0,
        mentioned: false,
        muted: false,
        lastMessage: null,
        updatedAt: 0,
      });
    }
    return out;
  }, [conversations, people, me.id, me.name]);

  /* ── open conversation ── */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = channels.find((c) => c.key === openKey) ?? null;
  const openId = open?.conversationId ?? null;
  const [loadingThread, setLoadingThread] = useState(false);
  const seenRef = useRef<Set<string>>(new Set());
  const [day, setDay] = useState<string | null>(null);
  const [days, setDays] = useState<ChatDay[]>([]);
  useEffect(() => {
    setDay(null);
    setDays([]);
  }, [openId]);

  const loadThread = useCallback(async (id: string, quiet = false, onDay: string | null = null) => {
    if (!quiet) setLoadingThread(true);
    try {
      const list = await listMessages(id, onDay ? { day: onDay, limit: 200 } : {});
      setMessages((prev) => {
        // Keep messages still sending; the server does not have them yet.
        const pending = onDay ? [] : (prev.get(id) ?? []).filter((m) => m.pending);
        return new Map(prev).set(id, [...list, ...pending]);
      });
      const last = list[list.length - 1];
      if (!onDay && last && looking() && !seenRef.current.has(last.id)) {
        seenRef.current.add(last.id);
        markRead(id, last.id)
          .then(() => setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0, mentioned: false } : c))))
          .catch(() => seenRef.current.delete(last.id));
      }
    } catch {
      /* the list poll reports connection problems */
    } finally {
      if (!quiet) setLoadingThread(false);
    }
  }, []);

  useEffect(() => {
    if (status !== "ready" || !openId) return;
    void loadThread(openId, false, day);
    if (day) return; // a past day does not change
    const t = window.setInterval(() => visible() && void loadThread(openId, true), THREAD_POLL_MS);
    return () => window.clearInterval(t);
  }, [status, openId, loadThread, day]);

  // Back at the app: show what came meanwhile, and only now mark it read.
  const isLooking = useLooking();
  useEffect(() => {
    if (isLooking && status === "ready" && openId && !day) void loadThread(openId, true);
    // Only on coming back; opening a conversation loads it above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLooking]);

  const openCount = openId ? (messages.get(openId)?.length ?? 0) : 0;
  useEffect(() => {
    if (status !== "ready" || !openId) return;
    let stale = false;
    listDays(openId)
      .then((list) => !stale && setDays(list))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [status, openId, openCount]);

  /** Opening a person with no conversation yet asks the server for one. */
  const select = useCallback(
    async (key: string) => {
      const ch = channels.find((c) => c.key === key);
      if (ch?.kind === "direct" && !ch.conversationId && ch.person) {
        const conv = await openDirect(ch.person.id);
        setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
        setOpenKey(conv.id);
        return;
      }
      setOpenKey(key);
    },
    [channels],
  );

  const startDm = useCallback(
    async (person: ChatPerson) => {
      const existing = channels.find((c) => c.kind === "direct" && c.person?.id === person.id);
      if (existing) return select(existing.key);
      setExtraDms((prev) => (prev.some((p) => p.id === person.id) ? prev : [...prev, person]));
      const conv = await openDirect(person.id);
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      setOpenKey(conv.id);
    },
    [channels, select],
  );

  /* ── send: shown at once, swapped for the server's copy ── */
  const send = useCallback(
    async (input: { body: string; taskId?: string | null; parentId?: string | null; mentions: string[]; attachments?: Attachment[] }) => {
      if (!open?.conversationId) throw new Error("Open a conversation first");
      const id = open.conversationId;
      const temp: ChatMessage = {
        id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        conversation_id: id,
        body: input.body,
        created_at: new Date().toISOString(),
        edited_at: null,
        parent_id: input.parentId ?? null,
        reply_count: 0,
        task_id: input.taskId ?? null,
        mentions: input.mentions,
        attachments: input.attachments ?? [],
        pending: true,
        author: { id: me.id, name: me.name },
      };
      setMessages((prev) => new Map(prev).set(id, [...(prev.get(id) ?? []), temp]));
      try {
        const msg = await sendMessage(id, { body: input.body, task_id: input.taskId ?? null, parent_id: input.parentId ?? null, mentions: input.mentions,
          // Only what the server keeps: links are made when messages are read.
          attachments: (input.attachments ?? []).map(({ key, name, type, size, duration }) => ({ key, name, type, size, duration: duration ?? undefined })),
        });
        setMessages((prev) => {
          const list = (prev.get(id) ?? []).filter((m) => m.id !== temp.id && m.id !== msg.id);
          const bumped = input.parentId ? list.map((m) => (m.id === input.parentId ? { ...m, reply_count: m.reply_count + 1 } : m)) : list;
          return new Map(prev).set(id, [...bumped, msg]);
        });
        setConversations((prev) => prev.map((c) => (c.id === id && !input.parentId ? { ...c, last_message: msg, updated_at: msg.created_at } : c)));
        return msg;
      } catch (err) {
        setMessages((prev) => new Map(prev).set(id, (prev.get(id) ?? []).filter((m) => m.id !== temp.id)));
        throw err;
      }
    },
    [open, me.id, me.name],
  );

  /* ── edit, unsend, delete for me ── */
  const replaceMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => {
      const list = prev.get(msg.conversation_id);
      if (!list) return prev;
      return new Map(prev).set(msg.conversation_id, list.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)));
    });
  }, []);
  const edit = useCallback(async (msg: ChatMessage, body: string) => replaceMessage(await editMessage(msg.id, body)), [replaceMessage]);
  const unsend = useCallback(async (msg: ChatMessage) => replaceMessage(await deleteMessage(msg.id)), [replaceMessage]);
  const hide = useCallback(async (msg: ChatMessage) => {
    await hideMessage(msg.id);
    setMessages((prev) => {
      const list = prev.get(msg.conversation_id);
      if (!list) return prev;
      return new Map(prev).set(msg.conversation_id, list.filter((m) => m.id !== msg.id));
    });
  }, []);

  const totalUnread = channels.reduce((n, c) => n + (isLooking && c.key === openKey ? 0 : c.unread), 0);

  return {
    status,
    error,
    channels,
    people,
    open,
    select,
    startDm,
    messages: openId ? (messages.get(openId) ?? []) : [],
    loadingThread,
    send,
    retry: loadList,
    day,
    setDay,
    days,
    edit,
    unsend,
    hide,
    isLooking,
    totalUnread,
  };
}

export type ChatState = ReturnType<typeof useChat>;
