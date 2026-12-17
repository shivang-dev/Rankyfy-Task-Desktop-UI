import { useSyncExternalStore } from "react";

/**
 * Messages typed but not sent, kept per conversation on this computer, so
 * leaving a chat does not lose them. Each signed-in person has their own.
 */
export interface Draft {
  text: string;
  taskId: string | null;
  updatedAt: number;
}

type Drafts = Record<string, Draft>;

const PREFIX = "rankyfy:desktop:drafts:";
/** Older drafts are dropped when they are read. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
let owner: string | null = null;
let drafts: Drafts = {};

function load(userId: string): Drafts {
  if (owner === userId) return drafts;
  owner = userId;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + userId) ?? "{}") as Drafts;
    drafts = Object.fromEntries(Object.entries(saved).filter(([, d]) => d?.text?.trim() && Date.now() - d.updatedAt < MAX_AGE_MS));
  } catch {
    drafts = {};
  }
  return drafts;
}

/** The project or the person, not the conversation id: a direct message only gets one once it starts. */
export function draftKey(channel: { key: string; projectId: string | null; person: { id: string } | null }, threadId?: string): string {
  const base = channel.projectId ? `project:${channel.projectId}` : channel.person ? `dm:${channel.person.id}` : channel.key;
  return threadId ? `${base}:thread:${threadId}` : base;
}

export const getDraft = (userId: string, key: string): Draft | null => load(userId)[key] ?? null;

export function setDraft(userId: string, key: string, draft: { text: string; taskId: string | null }) {
  const now = load(userId);
  const old = now[key];
  const keep = draft.text.trim().length > 0;
  if (keep ? old?.text === draft.text && old.taskId === draft.taskId : !old) return;
  const next = { ...now };
  if (keep) next[key] = { ...draft, updatedAt: Date.now() };
  else delete next[key];
  drafts = next;
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(next));
  } catch {
    /* storage full or blocked: kept until the app closes */
  }
  listeners.forEach((l) => l());
}

export const clearDraft = (userId: string, key: string) => setDraft(userId, key, { text: "", taskId: null });

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** All of this person's drafts, kept up to date. */
export const useDrafts = (userId: string): Drafts => useSyncExternalStore(subscribe, () => load(userId));
