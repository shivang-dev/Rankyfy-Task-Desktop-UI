import { invoke, isTauri } from "@tauri-apps/api/core";
import { Image } from "@tauri-apps/api/image";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";

import { snippet } from "./format";
import { plainText } from "./markdown";
import type { Channel } from "./use-chat";

const isWindows = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);

/** What was known about each conversation when the list was last looked at. */
export type Seen = Map<string, { unread: number; at: number }>;

export interface Alert {
  title: string;
  body: string;
}

const sentAt = (c: Channel) => (c.lastMessage ? new Date(c.lastMessage.created_at).getTime() : 0);

export const seenNow = (channels: Channel[]): Seen => new Map(channels.map((c) => [c.key, { unread: c.unread, at: sentAt(c) }]));

/** Notifications for what arrived since `before`. Muted conversations only count when they mention this person. */
export function newAlerts(before: Seen, channels: Channel[], me: string): Alert[] {
  const alerts: Alert[] = [];
  for (const c of channels) {
    if (c.unread === 0 || (c.muted && !c.mentioned)) continue;
    const was = before.get(c.key) ?? { unread: 0, at: 0 };
    const last = c.lastMessage;
    const isNew = !!last && sentAt(c) > was.at && last.author.id !== me && !last.removed;
    if (isNew) {
      const text = snippet(plainText(last.body), 140) || (last.attachments?.length ? "Sent a file" : "New message");
      alerts.push({ title: c.name, body: c.kind === "direct" ? text : `${last.author.name}: ${text}` });
    } else if (c.unread > was.unread) {
      // A reply in a thread, say, which the list does not carry.
      alerts.push({ title: c.name, body: "New message" });
    }
  }
  return alerts.length > 3 ? [{ title: "Rankyfy Task", body: `New messages in ${alerts.length} conversations` }] : alerts;
}

export function showAlerts(alerts: Alert[]) {
  if (!isTauri()) return;
  for (const a of alerts) void invoke("notify", { title: a.title, body: a.body }).catch(() => {});
}

export function flashWindow() {
  if (isTauri()) void getCurrentWindow().requestUserAttention(UserAttentionType.Informational).catch(() => {});
}

/** The unread count in the window title and on the dock or taskbar icon. */
export function showUnread(n: number) {
  const title = n > 0 ? `(${n}) Rankyfy Task` : "Rankyfy Task";
  document.title = title;
  if (!isTauri()) return;
  const win = getCurrentWindow();
  void win.setTitle(title).catch(() => {});
  if (isWindows) void overlay(n).then((icon) => win.setOverlayIcon(icon)).catch(() => {});
  else void win.setBadgeCount(n > 0 ? n : undefined).catch(() => {});
}

/** Windows has no badge count, only a small picture over the taskbar icon. */
async function overlay(n: number): Promise<Image | undefined> {
  if (n <= 0) return undefined;
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return undefined;
  g.fillStyle = "#d92d20";
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  g.fill();
  const label = n > 9 ? "9+" : String(n);
  g.fillStyle = "#fff";
  g.font = `bold ${label.length > 1 ? 18 : 23}px "Segoe UI", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, size / 2, size / 2 + 1);
  return Image.new(new Uint8Array(g.getImageData(0, 0, size, size).data.buffer), size, size);
}

/** Whether closing the window leaves the app running in the tray. */
export function keepRunning(on: boolean) {
  if (isTauri()) void invoke("keep_running", { on }).catch(() => {});
}
