import { request } from "./api";
import { cleanAttachments, type Attachment } from "./files";

/** Team chat: one conversation per project for its team, plus direct messages. */

const BASE = "/agency/chat";

export interface ChatPerson {
  id: string;
  name: string;
  /** owner | team_lead | manager | member */
  role?: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  author: ChatPerson;
  body: string;
  created_at: string;
  edited_at: string | null;
  parent_id: string | null;
  reply_count: number;
  task_id: string | null;
  mentions: string[];
  attachments?: Attachment[];
  seen_by?: ChatPerson[];
  seen_count?: number;
  /** Shown before the server has it, on the sender's screen only. */
  pending?: boolean;
  removed?: boolean;
  removed_at?: string | null;
  removed_by?: ChatPerson | null;
}

export interface Conversation {
  id: string;
  kind: "project" | "direct";
  project_id: string | null;
  project_name?: string | null;
  project_domain?: string | null;
  member_ids: string[];
  members?: ChatPerson[];
  member_count?: number;
  last_message: ChatMessage | null;
  unread_count: number;
  mentioned: boolean;
  muted: boolean;
  updated_at: string;
}

export interface ChatEdit {
  old_body: string;
  new_body: string;
  edited_at: string;
  editor: ChatPerson;
}

export interface ChatDay {
  /** YYYY-MM-DD in the reader's zone */
  day: string;
  count: number;
  first_at: string;
  last_at: string;
}

export interface ChatSummary {
  summary: string;
  highlights: string[];
  action_items: Array<{ text: string; owner_id?: string | null; owner_name?: string | null }>;
  day: string | null;
  message_count: number;
  generated_at: string;
  cached: boolean;
}

/** The reader's own time zone, so days and times are theirs. */
export function myZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** A message with nothing left out, so one odd message cannot stop the app. */
const clean = (m: ChatMessage): ChatMessage => ({
  ...m,
  body: m.body ?? "",
  author: { ...m.author, id: m.author?.id ?? "", name: m.author?.name || "Unknown user" },
  mentions: m.mentions ?? [],
  attachments: cleanAttachments(m.attachments),
});
const cleanConversation = (c: Conversation): Conversation => ({
  ...c,
  members: c.members?.map((p) => ({ ...p, name: p.name || "Unknown user" })),
  last_message: c.last_message ? clean(c.last_message) : null,
});

export const listConversations = () => request<Conversation[]>("GET", `${BASE}/conversations`).then((list) => list.map(cleanConversation));

export function listMessages(conversationId: string, opts: { parentId?: string; limit?: number; day?: string } = {}) {
  const q = new URLSearchParams();
  if (opts.day) {
    q.set("day", opts.day);
    q.set("tz", myZone());
  }
  if (opts.parentId) q.set("parent_id", opts.parentId);
  q.set("limit", String(opts.limit ?? 50));
  return request<ChatMessage[]>("GET", `${BASE}/conversations/${conversationId}/messages?${q}`).then((list) => list.map(clean));
}

export const listDays = (conversationId: string) =>
  request<ChatDay[]>("GET", `${BASE}/conversations/${conversationId}/days?tz=${encodeURIComponent(myZone())}`);

export const summaryAccess = () => request<{ can_summarize: boolean; reason: string | null }>("GET", `${BASE}/summary-access`);

export const summarize = (conversationId: string, day?: string | null) =>
  request<ChatSummary>("POST", `${BASE}/conversations/${conversationId}/summary`, day ? { day, tz: myZone() } : { tz: myZone() });

export const sendMessage = (conversationId: string, input: { body: string; parent_id?: string | null; task_id?: string | null; mentions?: string[]; attachments?: Attachment[] }) =>
  request<ChatMessage>("POST", `${BASE}/conversations/${conversationId}/messages`, input).then(clean);

export const openDirect = (userId: string) => request<Conversation>("POST", `${BASE}/direct`, { user_id: userId }).then(cleanConversation);

export const markRead = (conversationId: string, lastMessageId: string) =>
  request<{ ok: boolean }>("POST", `${BASE}/conversations/${conversationId}/read`, { last_message_id: lastMessageId });

export const editMessage = (messageId: string, body: string) => request<ChatMessage>("PATCH", `${BASE}/messages/${messageId}`, { body }).then(clean);

/** Unsends for everyone (the author), or removes it (a lead or the owner). */
export const deleteMessage = (messageId: string) => request<ChatMessage>("DELETE", `${BASE}/messages/${messageId}`).then(clean);

/** Deletes a message for the caller only. */
export const hideMessage = (messageId: string) => request<{ ok: boolean }>("POST", `${BASE}/messages/${messageId}/hide`, {});

export const listEdits = (messageId: string) => request<ChatEdit[]>("GET", `${BASE}/messages/${messageId}/edits`);
