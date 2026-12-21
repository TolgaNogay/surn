import type { ReactNode } from "react";

/** A titled box of settings. Children are separated by lines. */
export function SettingsCard({
  className = "",
  title,
  header,
  action,
  children,
}: {
  className?: string;
  title?: string;
  header?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-b-2 bg-muted/50 p-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1.5 pb-2.5">
        {header ?? <h2 className="text-sm font-medium">{title}</h2>}
        {action}
      </div>
      <div className="divide-y rounded-xl border bg-card *:p-4 sm:*:p-5">{children}</div>
    </section>
  );
}
