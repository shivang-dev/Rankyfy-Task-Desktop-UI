import { Fragment, type ReactNode } from "react";

import { cn } from "./format";
import { openExternal } from "../components/ui";

/**
 * The small Markdown that the composer writes: **bold**, _italic_,
 * ++underline++, ~~strike~~, `code`, [links](https://…), lists, quotes and
 * code blocks. Anything else shows as typed.
 */

type Block =
  | { kind: "text"; lines: string[] }
  | { kind: "code"; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "bullets"; items: string[] }
  | { kind: "numbers"; start: number; items: string[] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,4})[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      const body: string[] = [];
      const first = line.trimStart().slice(3);
      // ```one line``` stays on its line.
      if (first.endsWith("```") && first.length > 3) {
        out.push({ kind: "code", text: first.slice(0, -3) });
        continue;
      }
      // Text after the opening fence is a language name, or code typed on the same line.
      if (first.trim() && !/^[\w+-]+$/.test(first.trim())) body.push(first);
      let closed = false;
      for (i++; i < lines.length; i++) {
        const l = lines[i];
        if (l.trimEnd().endsWith("```")) {
          const before = l.trimEnd().slice(0, -3);
          if (before.trim()) body.push(before);
          closed = true;
          break;
        }
        body.push(l);
      }
      if (!closed && body.length === 0) {
        push(out, "```" + first);
        continue;
      }
      out.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = QUOTE.exec(line))) {
      const last = out[out.length - 1];
      if (last?.kind === "quote") last.lines.push(m[1]);
      else out.push({ kind: "quote", lines: [m[1]] });
    } else if ((m = BULLET.exec(line))) {
      const last = out[out.length - 1];
      if (last?.kind === "bullets") last.items.push(m[1]);
      else out.push({ kind: "bullets", items: [m[1]] });
    } else if ((m = NUMBER.exec(line))) {
      const last = out[out.length - 1];
      if (last?.kind === "numbers") last.items.push(m[2]);
      else out.push({ kind: "numbers", start: Number(m[1]), items: [m[2]] });
    } else {
      push(out, line);
    }
  }
  // A blank line between paragraphs stays; blank lines at the ends go.
  for (const b of out) if (b.kind === "text") while (b.lines.length && !b.lines[b.lines.length - 1].trim()) b.lines.pop();
  return out.filter((b) => b.kind !== "text" || b.lines.some((l) => l.trim()));
}

function push(out: Block[], line: string) {
  const last = out[out.length - 1];
  if (last?.kind === "text") last.lines.push(line);
  else out.push({ kind: "text", lines: [line] });
}

const INLINE = new RegExp(
  [
    "(`[^`\\n]+`)", // 1 code
    "\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)", // 2, 3 link
    "(https?:\\/\\/[^\\s<]*[^\\s<.,;:!?)\\]'\"])", // 4 bare link
    "\\*\\*(?!\\s)(.+?)\\*\\*", // 5 bold
    "\\+\\+(?!\\s)(.+?)\\+\\+", // 6 underline
    "~~(?!\\s)(.+?)~~", // 7 strike
    // Italic only around words, so snake_case, 2*3*4 and ¯\\_(ツ)_/¯ stay as typed.
    "(?<=^|[\\s(])\\*(?![\\s*])(.+?)(?<![\\s*])\\*(?=$|[\\s.,;:!?)])", // 8 italic
    "(?<=^|[\\s(])_(?![\\s_])(.+?)(?<![\\s_])_(?=$|[\\s.,;:!?)])", // 9 italic
    "(@[\\w.-]+(?:\\s[\\w.-]+)?)", // 10 mention
  ].join("|"),
  "g",
);

interface Ctx {
  names: string[];
  me?: string;
}

function inline(text: string, ctx: Ctx, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    last = at + m[0].length;
    const k = `${key}.${n++}`;
    if (m[1]) {
      out.push(
        <code key={k} className="rounded-[4px] border border-line bg-ink-50 px-1 py-px font-mono text-[0.88em] text-ink-900">
          {m[1].slice(1, -1)}
        </code>,
      );
    } else if (m[2] && m[3]) {
      out.push(<Link key={k} href={m[3]}>{inline(m[2], ctx, k)}</Link>);
    } else if (m[4]) {
      out.push(<Link key={k} href={m[4]}>{m[4]}</Link>);
    } else if (m[5]) {
      out.push(<strong key={k} className="font-semibold text-ink-900">{inline(m[5], ctx, k)}</strong>);
    } else if (m[6]) {
      out.push(<u key={k} className="underline-offset-2">{inline(m[6], ctx, k)}</u>);
    } else if (m[7]) {
      out.push(<s key={k} className="text-ink-500">{inline(m[7], ctx, k)}</s>);
    } else if (m[8] || m[9]) {
      out.push(<em key={k}>{inline(m[8] ?? m[9], ctx, k)}</em>);
    } else if (m[10]) {
      const p = m[10];
      const hit = /^@everyone(?![\w-])/.test(p) ? "everyone" : ctx.names.find((name) => p.slice(1).toLowerCase().startsWith(name.toLowerCase()));
      if (!hit) {
        out.push(p);
        continue;
      }
      const isMe = !!ctx.me && hit === ctx.me;
      out.push(
        <Fragment key={k}>
          <span className={cn("rounded px-0.5 font-medium", isMe ? "bg-brand-100 text-brand-700" : "bg-ink-100 text-ink-900")}>@{hit}</span>
          {p.slice(1 + hit.length)}
        </Fragment>,
      );
    }
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      title={href}
      onClick={(e) => {
        e.preventDefault();
        openExternal(href);
      }}
      className="text-ink-900 underline decoration-ink-300 underline-offset-2 transition-colors hover:decoration-ink-900"
    >
      {children}
    </a>
  );
}

const lines = (list: string[], ctx: Ctx, key: string) =>
  list.map((l, i) => (
    <Fragment key={i}>
      {i > 0 && "\n"}
      {inline(l, ctx, `${key}.${i}`)}
    </Fragment>
  ));

/** A message body, formatted. */
export function Markdown({ text, names, me }: { text: string; names: string[]; me?: string }) {
  const list = blocks(text);
  if (list.length === 0) return null;
  return (
    <div className="space-y-1.5 break-words text-[14.5px] leading-[22px] text-ink-800 compact:space-y-1 compact:leading-5">
      {list.map((b, i) => {
        const ctx = { names, me };
        const key = String(i);
        switch (b.kind) {
          case "code":
            return (
              <pre key={i} className="overflow-x-auto rounded-lg border border-line bg-ink-50 px-3 py-2 font-mono text-[13px] leading-5 text-ink-900">
                {b.text}
              </pre>
            );
          case "quote":
            return (
              <blockquote key={i} className="whitespace-pre-wrap border-l-[3px] border-ink-100 pl-3 text-ink-700">
                {lines(b.lines, ctx, key)}
              </blockquote>
            );
          case "bullets":
            return (
              <ul key={i} className="list-disc space-y-0.5 pl-5 marker:text-ink-300">
                {b.items.map((item, j) => <li key={j}>{inline(item, ctx, `${key}.${j}`)}</li>)}
              </ul>
            );
          case "numbers":
            return (
              <ol key={i} start={b.start} className="list-decimal space-y-0.5 pl-6 marker:text-ink-500 marker:tabular-nums">
                {b.items.map((item, j) => <li key={j}>{inline(item, ctx, `${key}.${j}`)}</li>)}
              </ol>
            );
          default:
            return (
              <p key={i} className="whitespace-pre-wrap">
                {lines(b.lines, ctx, key)}
              </p>
            );
        }
      })}
    </div>
  );
}

/** A body as one plain line, for previews and notifications. */
export function plainText(text: string): string {
  return text
    .replace(/```[\w+-]*\n?/g, "")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/(\*\*|\+\+|~~|`)(?!\s)(.+?)\1/g, "$2")
    .replace(/(?<=^|[\s(])([*_])(?![\s*_])(.+?)\1(?=$|[\s.,;:!?)])/g, "$2")
    .replace(/^\s*(?:>|[-*•]|\d{1,4}[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}
