import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { request, watchNotifications } from "./api";

/** A row of the notification bell, the same one the agency web app shows. */
export interface Notice {
  id: string;
  /** `escalation` is an alert that the managers told first did not open. */
  type: string;
  title: string;
  description: string;
  entity_type: string;
  entity_id: string;
  action_url: string;
  dedupe_key: string;
  is_read: boolean;
  created_at: string;
}

/** New rows come over the live stream. The list is still looked at now and then, and more often while the stream is down. */
const POLL_LIVE_MS = 5 * 60_000;
const POLL_MS = 30_000;
const LIMIT = 100;

export const isUrgent = (n: Notice) => n.type === "escalation";
/** One of the alerts about new, due, overdue and waiting tasks. */
const isTaskAlert = (n: Notice) => n.dedupe_key.startsWith("task_alert");

/** The server writes UTC times without saying so. */
export const sentAt = (n: Notice) => new Date(/Z|[+-]\d\d:?\d\d$/.test(n.created_at) ? n.created_at : `${n.created_at}Z`);

/**
 * The bell: what it holds, what is unread, and `onNew` for what arrived since
 * the last look. Chat messages are left out, as the conversation list has them.
 */
export function useNotifications(onNew: (fresh: Notice[]) => void) {
  const [items, setItems] = useState<Notice[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Read here already, whatever an answer that was on its way still says.
  const readHere = useRef(new Set<string>());
  const newest = useRef<number | null>(null);
  const lastLoad = useRef(0);
  const busy = useRef(false);
  const live = useRef(false);
  const tell = useRef(onNew);
  tell.current = onNew;

  const arrived = useRef<Notice[]>([]);
  const gather = useRef<number | undefined>(undefined);
  /** Ids already told, as the stream and the list both bring them. */
  const told = useRef(new Set<string>());
  const announce = useCallback((rows: Notice[]) => {
    const fresh = rows.filter((n) => !n.is_read && !told.current.has(n.id));
    for (const n of fresh) told.current.add(n.id);
    if (fresh.length > 0) tell.current(fresh);
  }, []);
  const add = useCallback(
    (rows: Notice[]) => {
      setItems((now) => {
        const known = new Set((now ?? []).map((n) => n.id));
        return [...rows.filter((n) => !known.has(n.id)).reverse(), ...(now ?? [])].slice(0, LIMIT);
      });
      announce(rows);
    },
    [announce],
  );

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    lastLoad.current = Date.now();
    try {
      const rows = await request<Notice[]>("GET", `/agency/notifications?limit=${LIMIT}`);
      const list = rows
        .filter((n) => n.entity_type !== "chat")
        .map((n) => (readHere.current.has(n.id) ? { ...n, is_read: true } : n));
      setFailed(false);
      // The server also answers with an empty list when it could not look.
      setItems((now) => {
        if (list.length === 0 && now?.length) return now;
        // One that came over the live stream while this answer was on its way.
        const latest = list.length > 0 ? sentAt(list[0]).getTime() : 0;
        const later = (now ?? []).filter((n) => sentAt(n).getTime() > latest && !list.some((one) => one.id === n.id));
        return [...later, ...list];
      });
      const before = newest.current;
      const latest = list.reduce((max, n) => Math.max(max, sentAt(n).getTime()), before ?? 0);
      newest.current = latest;
      if (before === null) return; // what was there when the app opened is not news
      announce(list.filter((n) => sentAt(n).getTime() > before));
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }, [announce]);

  useEffect(() => {
    void load();
    const due = () => Date.now() - lastLoad.current >= (live.current ? POLL_LIVE_MS : POLL_MS) - 1_000 && void load();
    // The app ticks even while its window is hidden, so alerts keep coming.
    const ticks = isTauri() ? listen("tick", due) : null;
    const t = ticks ? undefined : window.setInterval(due, POLL_MS);
    window.addEventListener("focus", due);
    return () => {
      window.clearInterval(t);
      void ticks?.then((stop) => stop());
      window.removeEventListener("focus", due);
    };
  }, [load]);

  const showRead = useCallback((which: (n: Notice) => boolean) => {
    setItems((now) => {
      if (!now?.some((n) => !n.is_read && which(n))) return now;
      return now.map((n) => {
        if (n.is_read || !which(n)) return n;
        readHere.current.add(n.id);
        return { ...n, is_read: true };
      });
    });
  }, []);

  useEffect(
    () =>
      watchNotifications<Notice>(
        (update) => {
          if (update.kind === "read") {
            const ids = new Set(update.data.ids);
            showRead((n) => ids.has(n.id));
          } else if (update.kind === "resync") {
            void load();
          } else if (update.kind === "created") {
            const n = update.data;
            if (n.entity_type === "chat") return;
            arrived.current = [...arrived.current, n];
            // Several sent at once are told as one.
            window.clearTimeout(gather.current);
            gather.current = window.setTimeout(() => {
              const fresh = arrived.current;
              arrived.current = [];
              add(fresh);
            }, 300);
          }
        },
        (open) => {
          // What came while it was down is only in the list.
          if (open && !live.current) void load();
          live.current = open;
        },
      ),
    [load, showRead, add],
  );

  const read = useCallback(
    (n: Notice) => {
      if (n.is_read) return;
      showRead((one) => one.id === n.id);
      void request("POST", "/agency/notifications/read", { notification_ids: [n.id] }).catch(() => {});
    },
    [showRead],
  );

  const unreadIds = useMemo(() => (items ?? []).filter((n) => !n.is_read).map((n) => n.id), [items]);
  const readAll = useCallback(() => {
    if (unreadIds.length === 0) return;
    const ids = new Set(unreadIds);
    showRead((n) => ids.has(n.id));
    // By id: `all` would also mark the chat's rows.
    void request("POST", "/agency/notifications/read", { notification_ids: unreadIds }).catch(() => {});
  }, [unreadIds, showRead]);

  /** Opening a task counts as reading its alerts, so they are not passed on to the Director. */
  const readTask = useCallback(
    (taskId: string) => {
      showRead((n) => isTaskAlert(n) && n.entity_type === "task" && n.entity_id === taskId);
      void request("POST", "/agency/notifications/read", { task_id: taskId }).catch(() => {});
    },
    [showRead],
  );

  return { items, failed, unread: unreadIds.length, reload: load, read, readAll, readTask };
}

export type Bell = ReturnType<typeof useNotifications>;
