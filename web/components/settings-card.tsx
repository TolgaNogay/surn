import type { ReactNode } from "react";

/** A titled box of settings. Children are separated by lines. */
export function SettingsCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-b-2 bg-muted/50 p-1.5">
      <h2 className="px-3 pt-1.5 pb-2.5 text-sm font-medium">{title}</h2>
      <div className="divide-y rounded-xl border bg-card *:p-4 sm:*:p-5">{children}</div>
    </section>
  );
}
