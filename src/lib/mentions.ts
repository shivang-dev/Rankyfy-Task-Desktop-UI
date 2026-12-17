import type { ChatPerson } from "./chat";

const WORD = /[\p{L}\p{N}_]/u;

/** Where an "@name" is being typed right before the cursor, if one is. */
export function typedMention(text: string, caret: number): { start: number; query: string } | null {
  const m = /(?:^|[\s(])@([^\s@]{0,30})$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[1].length - 1, query: m[1] } : null;
}

/** Whether a message calls everyone in the chat. */
export const callsEveryone = (body: string) => /(^|[\s(])@everyone(?![\p{L}\p{N}_])/u.test(body);

/**
 * The people named with an @ in a message. The longest name wins, so
 * "@Sam Lee" does not also call Sam. Where several people share a name, those
 * chosen from the list are meant, else those in the chat.
 */
export function mentioned(body: string, people: ChatPerson[], chosen: Set<string>, inChat: Set<string>): ChatPerson[] {
  const byName = new Map<string, ChatPerson[]>();
  for (const p of people) if (p.name) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const found = new Map<string, ChatPerson>();
  for (let at = body.indexOf("@"); at >= 0; at = body.indexOf("@", at + 1)) {
    const rest = body.slice(at + 1);
    const name = names.find((n) => rest.startsWith(n) && !WORD.test(rest[n.length] ?? " "));
    if (!name) continue;
    const same = byName.get(name)!;
    const picked = same.filter((p) => chosen.has(p.id));
    const here = same.filter((p) => inChat.has(p.id));
    for (const p of picked.length ? picked : here.length ? here : same) found.set(p.id, p);
  }
  return [...found.values()];
}
