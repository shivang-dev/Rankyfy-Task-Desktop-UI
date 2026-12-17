import { EyeOff, Loader2 } from "lucide-react";

import logo from "../assets/logo.png";
import type { ChatPerson } from "../lib/chat";
import { useHelp } from "./Help";

/** Someone named in a message is not in that chat. Only the sender sees this. */
export interface Outsiders {
  id: string;
  channelKey: string;
  /** The thread the message was sent in, if it was. */
  threadId: string | null;
  people: ChatPerson[];
  status: "idle" | "adding" | "done";
}

export function OutsiderNote({ note, projectName, canAdd, onAdd, onDismiss }: {
  note: Outsiders;
  /** None in a direct message, which nobody can be added to. */
  projectName: string | null;
  canAdd: boolean;
  onAdd: () => void;
  onDismiss: () => void;
}) {
  const help = useHelp();
  const names = note.people.map((p) => p.name);
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const button = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-50";
  return (
    <div role="status" className="mt-3 flex gap-3 rounded-xl border border-line bg-ink-50 px-3 py-3">
      <img src={logo} alt="" className="size-8 shrink-0 object-contain" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[12.5px] text-ink-500">
          <EyeOff className="size-3.5" strokeWidth={1.75} />
          Only you can see this
        </p>
        <p className="mt-1 text-[14px] leading-5 text-ink-800">
          {note.status === "done"
            ? `${who} ${names.length === 1 ? "is" : "are"} now on ${projectName} and can read this chat.`
            : projectName
              ? `${who} ${names.length === 1 ? "is" : "are"} not on ${projectName}, so they will not see this message or hear of it.`
              : `${who} will not see this, as it is a direct message. Mention them in the chat of a project they are on.`}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {projectName && note.status !== "done" && (canAdd ? (
            <button type="button" onClick={onAdd} disabled={note.status === "adding"} className={`${button} bg-ink-900 text-surface hover:bg-ink-800`}>
              {note.status === "adding" && <Loader2 className="size-3.5 animate-spin" />}
              Add to project and notify
            </button>
          ) : (
            <button type="button" onClick={() => help("access")} className={`${button} border border-line-strong bg-surface text-ink-800 hover:bg-ink-100`}>
              Who can add them
            </button>
          ))}
          <button type="button" onClick={onDismiss} disabled={note.status === "adding"} className={`${button} text-ink-500 hover:bg-ink-100 hover:text-ink-900`}>
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
