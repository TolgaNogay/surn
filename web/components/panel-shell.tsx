"use client";

import { DIconChevronRight, DIconClose, DIconMenu, DIconSidebar } from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { Logo } from "@/components/logo";
import { MenuSearch } from "@/components/menu-search";
import { PageHeader } from "@/components/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useText } from "@/lib/language";
import { findPage, menu, menuPath, type MenuItem } from "@/lib/menu";
import { useStored } from "@/lib/stored";

/** The sidebar and title around every page of the signed-in panel. */
export function PanelShell({ children }: { children: ReactNode }) {
  const t = useText();
  const path = usePathname();
  // On phones the menu is folded, and remembers the page it was opened on so that it closes after a tap.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === path;
  const page = findPage(path);
  // Only wide screens narrow the sidebar to its icons. On phones the styles below ignore it.
  const [width, setWidth] = useStored("sidebar");
  const narrow = width === "narrow";
  const narrowLabel = t(narrow ? "menu.widen" : "menu.narrow");
  // On a short screen the open page can be below the edge of the menu.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    nav.current?.querySelector("[aria-current=page]")?.scrollIntoView?.({ block: "nearest" });
  }, [path]);
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside
        data-narrow={narrow ? "" : undefined}
        className="group/side shrink-0 border-b bg-sidebar md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:flex-col md:border-r md:border-b-0 md:data-narrow:w-17"
      >
        <div className="flex items-center justify-between p-4 md:pb-3">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="pt-0.5 text-xs text-muted-foreground md:group-data-narrow/side:hidden">{`v${process.env.NEXT_PUBLIC_VERSION}`}</span>
          </div>
          <div className="flex md:group-data-narrow/side:hidden">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon-lg"
              className="md:hidden"
              aria-label={t(open ? "menu.close" : "menu.open")}
              aria-expanded={open}
              onClick={() => setOpenedOn(open ? null : path)}
            >
              {open ? <DIconClose /> : <DIconMenu />}
            </Button>
          </div>
        </div>
        <div className={`${open ? "flex" : "hidden"} min-h-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex`}>
          <MenuSearch />
          <nav ref={nav} aria-label={t("menu.label")} className="-mx-2 min-h-0 flex-1 space-y-5 overflow-y-auto px-2 pb-2">
            {menu.map((group, i) => (
              <div key={i}>
                {group.title && (
                  <p className="mb-1.5 px-1 text-xs text-muted-foreground md:group-data-narrow/side:h-px md:group-data-narrow/side:overflow-hidden md:group-data-narrow/side:bg-border">
                    {t(group.title)}
                  </p>
                )}
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.title}>
                      <Item item={item} path={menuPath(path)} narrow={narrow} onWiden={() => setWidth(null)} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="flex items-end gap-2 border-t pt-4 md:group-data-narrow/side:flex-col md:group-data-narrow/side:items-stretch">
            <AccountMenu />
            <Button
              variant="ghost"
              className="hidden h-10 px-2.5 md:inline-flex"
              aria-label={narrowLabel}
              title={narrowLabel}
              onClick={() => setWidth(narrow ? null : "narrow")}
            >
              <DIconSidebar />
            </Button>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-6 md:p-10">
        {page && !page.ownTitle && <PageHeader title={t(page.title)} above={page.parent && t(page.parent)} />}
        {children}
      </main>
    </div>
  );
}

const row =
  "group flex w-full items-center gap-3 rounded-lg text-sm font-medium text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";

type ItemProps = { item: MenuItem; path: string; narrow: boolean; onWiden: () => void };

function Item({ item, path, narrow, onWiden }: ItemProps) {
  const t = useText();
  const inside = "pages" in item && item.pages.some((page) => page.href === path);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = inside || ("href" in item && item.href === path);
  const label = (
    <>
      <span
        className={`grid size-8 shrink-0 place-items-center rounded-lg border border-b-2 bg-background transition-colors ${
          active ? "border-primary/60 text-primary" : "text-foreground/70 group-hover:text-foreground"
        }`}
      >
        <item.icon className="size-4" />
      </span>
      <span className={`md:group-data-narrow/side:sr-only ${active ? "text-foreground" : ""}`}>{t(item.title)}</span>
    </>
  );
  const title = narrow ? t(item.title) : undefined;
  if ("href" in item) {
    return (
      <Link href={item.href} title={title} aria-current={active ? "page" : undefined} className={row}>
        {label}
      </Link>
    );
  }
  const open = toggled ?? inside;
  function toggle() {
    // The pages of a section need the room, so a narrow sidebar widens first.
    if (narrow) onWiden();
    setToggled(narrow || !open);
  }
  return (
    <>
      <button type="button" aria-expanded={open} title={title} onClick={toggle} className={row}>
        {label}
        <DIconChevronRight className={`mr-1 ml-auto size-4 text-primary transition-transform md:group-data-narrow/side:hidden ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="my-1 ml-4 border-l pl-5 md:group-data-narrow/side:hidden">
          {item.pages.map((page) => (
            <li key={page.href}>
              <Link
                href={page.href}
                aria-current={page.href === path ? "page" : undefined}
                className="block rounded-lg px-2 py-1.5 text-sm text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:font-medium aria-[current=page]:text-primary"
              >
                {t(page.title)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
