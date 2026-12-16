import type { ReactNode } from "react";

/** One setting: what it is, and the control that changes it. */
export function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium text-ink-900">{title}</p>
        {hint && <p className="mt-0.5 text-[13px] leading-[18px] text-ink-500">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-1 text-[12.5px] font-medium text-ink-500">{title}</h3>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}
