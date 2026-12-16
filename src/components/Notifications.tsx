import { useEffect, useState } from "react";
import { AtSign, Bell as BellIcon, CalendarClock, ClipboardCheck, ListPlus, TriangleAlert, X } from "lucide-react";

import { cn, dayLabel, localDay, time } from "../lib/format";
import { isUrgent, sentAt, type Bell, type Notice } from "../lib/notifications";
import { IconButton, Modal } from "./ui";

const ICONS: Record<string, typeof BellIcon> = {
  escalation: TriangleAlert,
  deadline: CalendarClock,
  approval: ClipboardCheck,
  assignment: ListPlus,
  mention: AtSign,
};

/** Opens the bell, and counts what is unread in it. */
export function BellButton({ unread, onClick }: { unread: number; onClick: () => void }) {
  return (
    <span className="relative inline-flex">
      <IconButton label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} onClick={onClick}>
        <BellIcon className="bell-icon size-4" strokeWidth={1.75} />
      </IconButton>
      {unread > 0 && (
        <span className="pointer-events-none absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[10.5px] font-semibold tabular-nums text-white" aria-hidden>
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </span>
  );
}

export function NotificationsDialog({ bell, onOpen, onClose }: { bell: Bell; onOpen: (n: Notice) => void; onClose: () => void }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { reload } = bell;
  useEffect(() => void reload(), [reload]);
  const shown = (bell.items ?? []).filter((n) => !unreadOnly || !n.is_read);
  const today = localDay(new Date());

  return (
    <Modal label="Notifications" onClose={onClose} top className="max-w-[460px] self-start">
      <div className="flex h-14 items-center gap-2 border-b border-line pl-5 pr-3">
        <h2 className="flex-1 text-[15px] font-medium">Notifications</h2>
        <button
          type="button"
          onClick={bell.readAll}
          disabled={bell.unread === 0}
          className="h-8 rounded-lg px-2.5 text-[13px] font-medium text-ink-500 transition-colors enabled:hover:bg-ink-100 enabled:hover:text-ink-900 disabled:opacity-40"
        >
          Mark all read
        </button>
        <IconButton label="Close" shortcut="Esc" onClick={onClose}>
          <X className="size-4" strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="flex gap-1 border-b border-line px-4 py-2">
        {[false, true].map((only) => (
          <button
            key={String(only)}
            type="button"
            aria-pressed={unreadOnly === only}
            onClick={() => setUnreadOnly(only)}
            className={cn("h-7 rounded-md px-2.5 text-[13px] transition-colors", unreadOnly === only ? "bg-ink-100 font-medium text-ink-900" : "text-ink-500 hover:text-ink-900")}
          >
            {only ? `Unread${bell.unread ? ` (${bell.unread})` : ""}` : "All"}
          </button>
        ))}
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-2">
        {shown.length === 0 ? (
          <div className="px-3 py-8 text-center text-[13.5px] text-ink-500">
            {bell.items === null && !bell.failed ? (
              "Loading"
            ) : bell.items === null ? (
              <>
                Notifications could not load.{" "}
                <button type="button" onClick={() => void reload()} className="font-medium text-ink-900 underline underline-offset-2">
                  Try again
                </button>
              </>
            ) : unreadOnly ? (
              "You have read everything"
            ) : (
              "Nothing yet. Task alerts and mentions show here"
            )}
          </div>
        ) : (
          shown.map((n) => {
            const Icon = ICONS[n.type] ?? BellIcon;
            const at = sentAt(n);
            const clock = time(at.toISOString());
            return (
              <button key={n.id} type="button" onClick={() => onOpen(n)} className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-ink-100">
                <Icon className={cn("mt-0.5 size-4 shrink-0", isUrgent(n) ? "text-[#b42318] dark:text-[#ff9b8f]" : "text-ink-500")} strokeWidth={1.75} />
                <span className="min-w-0 flex-1">
                  {isUrgent(n) && <span className="block text-[12.5px] font-medium text-[#b42318] dark:text-[#ff9b8f]">Needs your attention</span>}
                  <span className={cn("block break-words text-[14px] leading-5", n.is_read ? "text-ink-700" : "font-medium text-ink-900")}>{n.title}</span>
                  {n.description && <span className="mt-0.5 block break-words text-[13px] leading-[18px] text-ink-500">{n.description}</span>}
                  <span className="mt-1 block text-[12px] tabular-nums text-ink-300">{localDay(at) === today ? clock : `${dayLabel(at)}, ${clock}`}</span>
                </span>
                {!n.is_read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
              </button>
            );
          })
        )}
      </div>
    </Modal>
  );
}
