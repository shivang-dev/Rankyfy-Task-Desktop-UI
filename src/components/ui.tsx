import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

import { cn, initials } from "../lib/format";

/** Opens a link in the system browser, not inside the app. */
export function openExternal(url: string) {
  if (isTauri()) void openUrl(url).catch(() => window.open(url, "_blank"));
  else window.open(url, "_blank", "noopener");
}

// Muted hues, so people are told apart without the list turning into a rainbow.
const HUES = [24, 200, 160, 265, 340, 45, 120, 220];
function hue(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return HUES[Math.abs(h) % HUES.length];
}

export function Avatar({ name, seed, size = "md" }: { name: string; seed?: string; size?: "sm" | "md" }) {
  const h = hue(seed ?? name);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-medium",
        "bg-[hsl(var(--h)_35%_92%)] text-[hsl(var(--h)_35%_32%)] dark:bg-[hsl(var(--h)_18%_22%)] dark:text-[hsl(var(--h)_40%_78%)]",
        size === "sm" ? "size-6 text-[11px]" : "size-8 text-[12px]",
      )}
      style={{ "--h": h } as React.CSSProperties}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function ProjectMark({ name, active }: { name: string; active?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md border text-[12px] font-medium transition-colors",
        active ? "border-transparent bg-ink-900 text-surface" : "border-line-strong bg-surface text-ink-700",
      )}
      aria-hidden
    >
      {name.trim()[0]?.toUpperCase() ?? "#"}
    </span>
  );
}

export function IconButton({ label, onClick, active, disabled, children, className, shortcut }: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      disabled={disabled}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 disabled:opacity-40",
        active ? "bg-ink-100 text-ink-900" : "text-ink-500 hover:bg-ink-100 hover:text-ink-900",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function PaneHeader({ icon, title, onClose }: { icon?: ReactNode; title: string; onClose: () => void }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
      {icon}
      <h3 className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{title}</h3>
      <IconButton label="Close" shortcut="Esc" onClick={onClose}>
        <X className="size-4" strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-ink-50 px-1 font-mono text-[11px] text-ink-500">{children}</kbd>;
}

/** A row of choices where one is picked. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-ink-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 rounded-md px-3 text-[13px] transition-colors duration-150",
            value === o.value ? "bg-surface font-medium text-ink-900 shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-ink-500 hover:text-ink-900",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 disabled:opacity-50", checked ? "bg-brand-600" : "bg-ink-300/60")}
    >
      <span className={cn("absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-150", checked && "translate-x-4")} />
    </button>
  );
}

/* ── toasts ── */

type ToastAction = { label: string; run: () => void };
type Toast = { id: number; text: string; tone: "error" | "info"; action?: ToastAction };
const ToastContext = createContext<(text: string, tone?: Toast["tone"], action?: ToastAction) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, tone: Toast["tone"] = "error", action?: ToastAction) => {
    const id = ++next.current;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone, action }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), action ? 9000 : 4500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex w-[min(92vw,420px)] -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              "animate-enter pointer-events-auto rounded-xl px-4 py-2.5 text-[13.5px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.16)]",
              t.tone === "error" ? "bg-[#b42318] text-white" : "bg-ink-900 text-surface",
            )}
          >
            {t.text}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action?.run();
                  setToasts((prev) => prev.filter((one) => one.id !== t.id));
                }}
                className="ml-3 underline underline-offset-2 hover:opacity-80"
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ── modal shell ── */

export function Modal({ label, onClose, children, className, top }: { label: string; onClose: () => void; children: ReactNode; className?: string; top?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={cn("fixed inset-0 z-40 flex justify-center overflow-y-auto bg-black/30 p-4 dark:bg-black/50", top ? "items-start pt-[10vh]" : "items-center")} onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label={label}
        className={cn("animate-enter w-full rounded-2xl border border-line bg-surface shadow-[0_16px_48px_rgba(0,0,0,0.18)]", className)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

/* ── confirm ── */

type Ask = { text: string; confirm: string; resolve: (ok: boolean) => void };
const ConfirmContext = createContext<(text: string, confirm?: string) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const confirm = useCallback((text: string, label = "Confirm") => new Promise<boolean>((resolve) => setAsk({ text, confirm: label, resolve })), []);
  const done = useCallback(
    (ok: boolean) => {
      ask?.resolve(ok);
      setAsk(null);
    },
    [ask],
  );
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ask) okRef.current?.focus();
  }, [ask]);
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {ask && (
        <Modal label="Confirm" onClose={() => done(false)} className="max-w-sm p-5">
          <p className="text-[14.5px] leading-5 text-ink-800">{ask.text}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => done(false)} className="h-9 rounded-lg border border-line-strong px-4 text-[13.5px] font-medium text-ink-800 transition-colors hover:bg-ink-50">
              Cancel
            </button>
            <button ref={okRef} type="button" onClick={() => done(true)} className="h-9 rounded-lg bg-ink-900 px-4 text-[13.5px] font-medium text-surface transition-colors hover:bg-ink-800">
              {ask.confirm}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
