"use client";

import { DIconChevronRight, DIconLogout, DIconMenu, DIconClose } from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { MenuSearch } from "@/components/menu-search";
import { useUser } from "@/components/session-gate";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import { findPage, menu, type MenuItem } from "@/lib/menu";

/** The sidebar and title around every page of the signed-in panel. */
export function PanelShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  // On phones the menu is folded, and remembers the page it was opened on so that it closes after a tap.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === path;
  const page = findPage(path);
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="shrink-0 border-b bg-sidebar md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:flex-col md:border-r md:border-b-0">
        <div className="flex items-center justify-between p-4 md:pb-3">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="pt-0.5 text-xs text-muted-foreground">v{process.env.NEXT_PUBLIC_VERSION}</span>
          </div>
          <div className="flex">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon-lg"
              className="md:hidden"
              aria-label={open ? "Menüyü kapat" : "Menüyü aç"}
              aria-expanded={open}
              onClick={() => setOpenedOn(open ? null : path)}
            >
              {open ? <DIconClose /> : <DIconMenu />}
            </Button>
          </div>
        </div>
        <div className={`${open ? "flex" : "hidden"} min-h-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex`}>
          <MenuSearch />
          <nav aria-label="Menü" className="-mx-2 min-h-0 flex-1 space-y-5 overflow-y-auto px-2 pb-2">
            {menu.map((group, i) => (
              <div key={i}>
                {group.title && <p className="mb-1.5 px-1 text-xs text-muted-foreground">{group.title}</p>}
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.title}>
                      <Item item={item} path={path} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <Account />
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-6 md:p-10">
        {page?.parent && <p className="mb-1 text-sm text-muted-foreground">{page.parent}</p>}
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">{page?.title}</h1>
        {children}
      </main>
    </div>
  );
}

const row =
  "group flex w-full items-center gap-3 rounded-lg text-sm font-medium text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";

function Item({ item, path }: { item: MenuItem; path: string }) {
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
      <span className={active ? "text-foreground" : undefined}>{item.title}</span>
    </>
  );
  if ("href" in item) {
    return (
      <Link href={item.href} aria-current={active ? "page" : undefined} className={row}>
        {label}
      </Link>
    );
  }
  const open = toggled ?? inside;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setToggled(!open)} className={row}>
        {label}
        <DIconChevronRight className={`mr-1 ml-auto size-4 text-primary transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="my-1 ml-4 border-l pl-5">
          {item.pages.map((page) => (
            <li key={page.href}>
              <Link
                href={page.href}
                aria-current={page.href === path ? "page" : undefined}
                className="block rounded-lg px-2 py-1.5 text-sm text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:font-medium aria-[current=page]:text-primary"
              >
                {page.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Account() {
  const router = useRouter();
  const user = useUser();
  const [error, setError] = useState("");

  async function logout() {
    setError("");
    try {
      await api.logout();
      router.replace("/login");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="border-t pt-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 px-1 text-sm">
          <p className="truncate font-medium">{user.fullName}</p>
          <p className="truncate text-muted-foreground">{user.username}</p>
        </div>
        <Button variant="outline" size="icon-lg" aria-label="Çıkış yap" title="Çıkış yap" onClick={logout}>
          <DIconLogout />
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 px-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
