import logo from "../assets/logo.png";
import { useHelp } from "./Help";

/** Shown to someone whose role has no chat, as the web app does not open it for them either. */
export function NoChat({ onSignOut }: { onSignOut: () => void }) {
  const help = useHelp();
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 bg-canvas p-6 text-center">
      <img src={logo} alt="" className="size-10 object-contain" />
      <h1 className="text-[17px] font-semibold text-ink-900">You do not have access to chat</h1>
      <p className="max-w-sm text-[14px] leading-5 text-ink-500">Your role in this workspace does not include it. Ask for a role that has the dashboard.</p>
      <div className="mt-1 flex gap-2">
        <button type="button" onClick={() => help("access")} className="h-9 rounded-lg bg-ink-900 px-4 text-[13.5px] font-medium text-surface transition-colors hover:bg-ink-800">
          Who to ask
        </button>
        <button type="button" onClick={onSignOut} className="h-9 rounded-lg border border-line-strong px-4 text-[13.5px] font-medium text-ink-800 transition-colors hover:bg-ink-50">
          Sign out
        </button>
      </div>
    </main>
  );
}
