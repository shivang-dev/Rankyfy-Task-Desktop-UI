import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Mail } from "lucide-react";

import { onRefused, type Refusal } from "../lib/api";
import { whoCanHelp, type HelpLevel } from "../lib/help";
import { Modal, PaneHeader, openExternal, useToast } from "./ui";

const HelpContext = createContext<(why: Refusal) => void>(() => {});
/** Opens the list of whom to ask. */
export const useHelp = () => useContext(HelpContext);

function subject(why: Refusal, level: HelpLevel["key"]) {
  if (why === "access") return "I need access in Rankyfy";
  return level === "owner" ? "Please upgrade our Rankyfy subscription" : "I reached a limit of our Rankyfy plan";
}

/** Team Leader, then management, then the Account Owner, each with an address to write to. */
function HelpDialog({ why, onClose }: { why: Refusal; onClose: () => void }) {
  const [levels, setLevels] = useState<HelpLevel[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    whoCanHelp()
      .then((found) => alive && setLevels(found))
      .catch((err) => alive && setError(err instanceof Error ? err.message : "The list could not load."));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Modal label="Who to ask" onClose={onClose} className="max-w-md overflow-hidden">
      <PaneHeader title="Who to ask" onClose={onClose} />
      <div className="max-h-[60vh] overflow-y-auto p-5">
        <p className="text-[13.5px] leading-5 text-ink-500">
          {why === "plan" ? "Only the Account Owner can upgrade the plan. Start at the top, and they can take it further." : "Start at the top and go down if you get no answer."}
        </p>
        {error && <p className="mt-4 text-[13.5px] text-ink-800">{error}</p>}
        {!error && !levels && <p className="mt-4 text-[13.5px] text-ink-500">Loading</p>}
        {levels?.length === 0 && <p className="mt-4 text-[13.5px] text-ink-800">You own this workspace, so there is nobody above you to ask.</p>}
        <ol className="mt-4 space-y-4">
          {levels?.map((level, index) => (
            <li key={level.key} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-50 text-[12.5px] font-medium tabular-nums text-ink-800">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] leading-6 font-medium text-ink-900">{level.name}</p>
                <ul className="mt-1 divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {level.people.map((p) => (
                    <li key={`${p.role}:${p.email}`}>
                      <button
                        type="button"
                        aria-label={`Email ${p.name}`}
                        onClick={() => openExternal(`mailto:${p.email}?subject=${encodeURIComponent(subject(why, level.key))}`)}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-ink-50"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] text-ink-900">
                            {p.name}
                            {level.key === "management" && <span className="text-ink-500"> · {p.role}</span>}
                          </span>
                          {p.name !== p.email && <span className="block truncate text-[12.5px] text-ink-500">{p.email}</span>}
                        </span>
                        <Mail className="size-4 shrink-0 text-ink-500" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}

/** Offers the list whenever the server refuses something the person did. */
export function HelpProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [why, setWhy] = useState<Refusal | null>(null);
  useEffect(
    () =>
      onRefused(async (refusal) => {
        // The owner has nobody to ask.
        const levels = await whoCanHelp().catch(() => []);
        if (!levels.length) return;
        const text = refusal === "plan" ? "Your workspace's plan does not allow this" : "You do not have access to do this";
        toast(text, "info", { label: "Who to ask", run: () => setWhy(refusal) });
      }),
    [toast],
  );
  return (
    <HelpContext.Provider value={setWhy}>
      {children}
      {why && <HelpDialog why={why} onClose={() => setWhy(null)} />}
    </HelpContext.Provider>
  );
}
