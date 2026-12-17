/** Formats dates, and leaves out one that cannot be read: Intl would stop the app over it. */
function formatter(options: Intl.DateTimeFormatOptions) {
  const intl = new Intl.DateTimeFormat(undefined, options);
  return { format: (d: Date) => (Number.isNaN(d.getTime()) ? "" : intl.format(d)) };
}
export const TIME = formatter({ hour: "numeric", minute: "2-digit" });
const DAY = formatter({ weekday: "long", day: "numeric", month: "long" });
export const SHORT = formatter({ day: "numeric", month: "short" });

/** A local YYYY-MM-DD. */
export function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A YYYY-MM-DD day as local midnight. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00`);

export function dayLabel(d: Date): string {
  const today = localDay(new Date());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const s = localDay(d);
  return s === today ? "Today" : s === localDay(y) ? "Yesterday" : DAY.format(d);
}

export const time = (iso: string) => TIME.format(new Date(iso)).toLowerCase();

export function listTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return localDay(d) === localDay(new Date()) ? TIME.format(d).toLowerCase() : SHORT.format(d);
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";

export const ROLE_TAG: Record<string, string> = { team_lead: "TL", manager: "PM", owner: "Owner" };

export const cn = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** A short preview of a message for the list. */
export function snippet(body: string, max = 60): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
