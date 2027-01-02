import type { Icon } from "@dokedu/icons/react";
import Link from "next/link";

export const navRow =
  "group flex min-h-11 w-full items-center gap-3 rounded-lg text-sm font-medium text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8";

export function NavLabel({ icon: RowIcon, title, active, danger }: { icon: Icon; title: string; active: boolean; danger?: boolean }) {
  const color = danger ? "text-destructive" : active ? "border-primary/60 text-primary" : "text-foreground/70 group-hover:text-foreground";
  return (
    <>
      <span className={`grid size-8 shrink-0 place-items-center rounded-lg border border-b-2 bg-background transition-colors ${color}`}>
        <RowIcon className="size-4" />
      </span>
      <span className={`md:group-data-narrow/side:sr-only ${active ? "text-foreground" : ""}`}>{title}</span>
    </>
  );
}

type Props = { href: string; icon: Icon; title: string; active: boolean; narrow: boolean; danger?: boolean; badge?: string; badgeSuccess?: boolean };

/** A row of the sidebar. A narrow one shows only icons, with the title as a tooltip. */
export function NavLink({ href, icon, title, active, narrow, danger, badge, badgeSuccess }: Props) {
  return (
    <Link href={href} title={narrow ? title : undefined} aria-current={active ? "page" : undefined} className={navRow}>
      <NavLabel icon={icon} title={title} active={active} danger={danger} />
      {badge && (
        <span className={`ml-auto rounded-full border px-2 py-0.5 text-[11px] font-medium md:group-data-narrow/side:hidden ${
          badgeSuccess
            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "bg-muted/60 text-muted-foreground"
        }`}>
          {badge}
        </span>
      )}
    </Link>
  );
}
