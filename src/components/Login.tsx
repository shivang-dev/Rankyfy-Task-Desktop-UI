import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import logo from "../assets/logo.png";
import { useAuth } from "../lib/auth";
import { openExternal } from "./ui";

const field =
  "h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-[14.5px] text-ink-900 transition-colors placeholder:text-ink-300 focus:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-600/15";

export function Login({ notice }: { notice?: string }) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setBusy(false);
    }
  }

  return (
    // Scrolls when the window is short, centred when there is room.
    <main className="h-full overflow-y-auto">
      <div className="flex min-h-full items-center justify-center px-4 py-8">
        <div className="animate-enter w-full max-w-[380px]">
          <div className="mb-6 flex items-center gap-3">
            <img src={logo} alt="" className="size-10 object-contain" />
            <div>
              <h1 className="text-[18px] font-semibold leading-6">Rankyfy Task</h1>
              <p className="text-[13.5px] text-ink-500">Talk with your team about every client project</p>
            </div>
          </div>

          <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] max-[420px]:p-5">
            <h2 className="text-[15px] font-medium">Sign in</h2>
            <p className="mb-5 mt-1 text-[13.5px] text-ink-500">With your Rankyfy email and password</p>

            {(error || notice) && (
              <p role="alert" className="mb-4 rounded-lg border border-[#b42318]/20 bg-[#b42318]/8 px-3 py-2 text-[13.5px] leading-5 text-[#b42318] dark:text-[#ff9b8f]">
                {error ?? notice}
              </p>
            )}

            <label className="mb-1.5 block text-[13.5px] font-medium text-ink-800" htmlFor="email">
              Email
            </label>
            <input id="email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mb-4`} />

            <label className="mb-1.5 block text-[13.5px] font-medium text-ink-800" htmlFor="password">
              Password
            </label>
            <div className="relative mb-5">
              <input id="password" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} pr-10`} />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-500 transition-colors hover:text-ink-900"
              >
                {show ? <EyeOff className="size-4" strokeWidth={1.75} /> : <Eye className="size-4" strokeWidth={1.75} />}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || !email.trim() || !password}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 text-[14.5px] font-medium text-white transition-[background-color,opacity,transform] duration-150 hover:bg-brand-700 active:scale-[0.98] disabled:opacity-45 dark:hover:bg-[#e85424]"
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              {busy ? "Signing in" : "Sign in"}
            </button>

            <button
              type="button"
              onClick={() => openExternal("https://agency.rankyfy.com/forgot-password")}
              className="mt-4 w-full text-center text-[13.5px] text-ink-500 transition-colors hover:text-ink-900"
            >
              Forgot your password?
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
