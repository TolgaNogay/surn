"use client";

import { DIconChevronLeft, DIconMail, DIconMessageCircle, DIconSend, DIconHash, DIconWebhook, DIconHistory, DIconChevronRight, DIconClose, DIconMenu, DIconSidebar } from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AppMenu } from "@/components/app-menu";
import { Assistant } from "@/components/assistant";
import { Logo } from "@/components/logo";
import { MenuSearch } from "@/components/menu-search";
import { NavLabel, NavLink, navRow } from "@/components/nav-link";
import { PageHeader } from "@/components/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { UpdateNotice } from "@/components/update-notice";
import { Button } from "@/components/ui/button";
import { appSlug } from "@/lib/app-menu";
import { useText } from "@/lib/language";
import { authProviders, findPage, menu, menuPath, settingsMenu, type MenuItem } from "@/lib/menu";
import { channels, names } from "@/lib/notifications";
import { useStored } from "@/lib/stored";

/** The sidebar and title around every page of the signed-in panel. */
export function PanelShell({ children }: { children: ReactNode }) {
  const t = useText();
  const path = usePathname();
  // On phones the menu is folded, and remembers the page it was opened on so that it closes after a tap.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === path;
  const page = findPage(path);
  const slug = appSlug(path);
  const notifications = path.startsWith("/notifications/");
  const settings = settingsMenu.some((group) => group.some((item) => item.href === path));
  const main = slug === null && !notifications && !settings;
  const section = slug !== null ? "app" : notifications ? "notifications" : settings ? "settings" : "main";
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
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <div className="flex h-9 items-center gap-2 pl-1 md:group-data-narrow/side:w-8 md:group-data-narrow/side:justify-center md:group-data-narrow/side:pl-0">
            <Logo />
            <span className="text-xs leading-none text-muted-foreground md:group-data-narrow/side:hidden">{`v${process.env.NEXT_PUBLIC_VERSION}`}</span>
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
          <nav ref={nav} aria-label={t("menu.label")} className="-mx-2 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-2">
            <div
              key={section}
              className={`space-y-5 duration-250 ease-out motion-safe:animate-in motion-safe:fade-in ${main ? "motion-safe:slide-in-from-left-4" : "motion-safe:slide-in-from-right-4"}`}
            >
              {slug !== null && (
                // Which app it is stands in the address, which is only known in the browser.
                <Suspense>
                  <AppMenu slug={slug} narrow={narrow} />
                </Suspense>
              )}
              {notifications && <NotificationMenu path={path} narrow={narrow} />}
              {settings && <SettingsMenu path={path} narrow={narrow} />}
              {main && menu.map((group, i) => (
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
            </div>
          </nav>
          <div className="space-y-3 border-t pt-4">
            <UpdateNotice />
            <div className="flex items-end gap-2 md:group-data-narrow/side:flex-col md:group-data-narrow/side:items-stretch">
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
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-6 pb-24 md:p-10 md:pb-24">
        {page && !page.ownTitle && <PageHeader title={t(page.title)} above={page.parent && t(page.parent)} />}
        {children}
      </main>
      <Assistant />
    </div>
  );
}

type ItemProps = { item: MenuItem; path: string; narrow: boolean; onWiden: () => void };

function Item({ item, path, narrow, onWiden }: ItemProps) {
  const t = useText();
  const inside = "pages" in item && item.pages.some((page) => page.href === path);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = inside || ("href" in item && item.href === path);
  const title = t(item.title);
  if ("href" in item) return <NavLink href={item.href} icon={item.icon} title={title} active={active} narrow={narrow} />;
  if (item.title === "menu.notifications") return <NavLink href="/notifications/email" icon={item.icon} title={title} active={active} narrow={narrow} />;
  if (item.title === "menu.settings") return <NavLink href="/settings/general" icon={item.icon} title={title} active={active} narrow={narrow} />;
  const open = toggled ?? inside;
  function toggle() {
    // The pages of a section need the room, so a narrow sidebar widens first.
    if (narrow) onWiden();
    setToggled(narrow || !open);
  }
  return (
    <>
      <button type="button" aria-expanded={open} title={narrow ? title : undefined} onClick={toggle} className={navRow}>
        <NavLabel icon={item.icon} title={title} active={active} />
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

const channelIcons = {email:DIconMail, discord:DIconMessageCircle, telegram:DIconSend, slack:DIconHash, webhook:DIconWebhook, history:DIconHistory};

function NotificationMenu({path,narrow}:{path:string;narrow:boolean}) {
  const t=useText();
  return <>
    <NavLink href="/" title={t("menu.notifications")} icon={DIconChevronLeft} active={false} narrow={narrow}/>
    <ul className="space-y-1 border-t pt-4">
      {channels.map(channel=>{
        const href="/notifications/"+channel;
        return <li key={channel} className={channel==="history"?"mt-4 border-t pt-4":""}>
          <NavLink href={href} title={t(names[channel])} icon={channelIcons[channel]} active={path===href} narrow={narrow}/>
        </li>
      })}
    </ul>
  </>;
}

function SettingsMenu({ path, narrow }: { path: string; narrow: boolean }) {
  const t = useText();
  const [activeHash, setActiveHash] = useState<string>("");

  useEffect(() => {
    if (path !== "/settings/authentication") return;
    const sync = () => setActiveHash(window.location.hash.slice(1));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [path]);

  function jumpTo(id: string) {
    setActiveHash(id);
    if (typeof window === "undefined") return;
    window.history.replaceState(null, "", `#${id}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }

  return (
    <>
      <NavLink href="/" title={t("menu.settings")} icon={DIconChevronLeft} active={false} narrow={narrow} />
      {settingsMenu.map((group, i) => (
        <ul key={i} className="space-y-1.5 border-t pt-4">
          {group.map((item) => (
            <li key={item.href}>
              <NavLink href={item.href} title={t(item.title)} icon={item.icon} active={path === item.href} narrow={narrow} />
              {item.href === "/settings/authentication" && path === "/settings/authentication" && (
                <ul className="mt-2 mb-3 ml-4 space-y-0.5 border-l border-border/70 pl-3 md:group-data-narrow/side:hidden">
                  {authProviders.map(([id, label]) => (
                    <li key={id}>
                      <a
                        href={`/settings/authentication#${id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          jumpTo(id);
                        }}
                        aria-current={activeHash === id ? "location" : undefined}
                        className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground/75 transition-colors outline-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=location]:bg-primary/10 aria-[current=location]:text-primary"
                      >
                        <span className="block truncate">{label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}
