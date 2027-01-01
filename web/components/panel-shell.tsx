"use client";

import { DIconChevronLeft, DIconMail, DIconMessageCircle, DIconSend, DIconHash, DIconWebhook, DIconHistory, DIconChevronRight, DIconClose, DIconMenu, DIconSidebar } from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AppMenu } from "@/components/app-menu";
import { Logo } from "@/components/logo";
import { MenuSearch } from "@/components/menu-search";
import { NavLabel, NavLink, navRow } from "@/components/nav-link";
import { PageHeader } from "@/components/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { UpdateNotice } from "@/components/update-notice";
import { SupportNotice } from "@/components/support-notice";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useLoaded } from "@/lib/loaded";
import { appSlug } from "@/lib/app-menu";
import { useText } from "@/lib/language";
import { authProviders, findPage, menu, menuPath, settingsMenu, type MenuItem } from "@/lib/menu";
import { channels, names } from "@/lib/notifications";
import { useStored } from "@/lib/stored";

function MailNavLink({ active, narrow }: { active: boolean; narrow: boolean }) {
  const t = useText();
  const { data, reload } = useLoaded(api.mailStatus);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("surn:mail-changed", refresh);
    return () => window.removeEventListener("surn:mail-changed", refresh);
  }, [reload]);
  return (
    <NavLink href="/mail" icon={DIconMail} title={t("menu.mail")} active={active} narrow={narrow}
      badgeSuccess={data?.enabled}
      badge={data ? t(data.enabled ? "menu.mailOn" : "menu.mailOff") : undefined} />
  );
}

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
  const menuToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    nav.current?.querySelector("[aria-current=page]")?.scrollIntoView?.({ block: "nearest" });
  }, [path]);
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside
        data-narrow={narrow ? "" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpenedOn(null);
            menuToggle.current?.focus();
          }
        }}
        className="group/side shrink-0 border-b bg-sidebar md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:flex-col md:border-r md:border-b-0 md:data-narrow:w-17"
      >
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <div className="flex h-9 items-center gap-2 pl-1 md:group-data-narrow/side:w-8 md:group-data-narrow/side:justify-center md:group-data-narrow/side:pl-0">
            <Link
              href="/"
              aria-label={`Surn — ${t("menu.overview")}`}
              onClick={() => setOpenedOn(null)}
              className="inline-flex min-h-11 items-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden"
            >
              <Logo />
            </Link>
            <span className="hidden md:inline-flex"><Logo /></span>
            <span className="text-xs leading-none text-muted-foreground md:group-data-narrow/side:hidden">{`v${process.env.NEXT_PUBLIC_VERSION}`}</span>
          </div>
          <div className="flex md:group-data-narrow/side:hidden">
            <ThemeToggle />
            <Button
              ref={menuToggle}
              variant="ghost"
              size="icon-lg"
              className="md:hidden"
              aria-label={t(open ? "menu.close" : "menu.open")}
              aria-expanded={open}
              aria-controls="panel-navigation"
              onClick={() => setOpenedOn(open ? null : path)}
            >
              {open ? <DIconClose /> : <DIconMenu />}
            </Button>
          </div>
        </div>
        <div id="panel-navigation" className={`${open ? "flex" : "hidden"} max-h-[calc(100dvh-4rem)] min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 md:flex md:max-h-none md:overflow-visible`}>
          <MenuSearch />
          <nav ref={nav} onClick={(event) => {
            if ((event.target as HTMLElement).closest("a[href]")) setOpenedOn(null);
          }} aria-label={t("menu.label")} className="-mx-2 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2 pb-2">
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
            <SupportNotice />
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
      <main className="flex min-w-0 flex-1 flex-col p-4 pb-24 sm:p-6 sm:pb-24 md:p-10 md:pb-24">
        {page && !page.ownTitle && <PageHeader title={t(page.title)} above={page.parent && t(page.parent)} />}
        {children}
      </main>
    </div>
  );
}

function BrandLogo({ brand }: { brand: "github" | "cloudflare" | "storage" }) {
  if (brand === "storage") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" className="size-4 shrink-0 text-foreground">
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 6.5c0-1.38 3.36-2.5 7.5-2.5s7.5 1.12 7.5 2.5-3.36 2.5-7.5 2.5-7.5-1.12-7.5-2.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 6.5v5c0 1.38 3.36 2.5 7.5 2.5s7.5-1.12 7.5-2.5v-5" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 11.5v5c0 1.38 3.36 2.5 7.5 2.5s7.5-1.12 7.5-2.5v-5" />
      </svg>
    );
  }
  if (brand === "cloudflare") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0">
        <path
          fill="#F38020"
          d="M16.51 15.86c.14-.48.09-.93-.14-1.26-.21-.31-.56-.49-.99-.51l-8.04-.1c-.06 0-.11-.03-.14-.07-.03-.04-.03-.1-.02-.15.03-.09.12-.16.22-.16l8.11-.1c.96-.04 2-.82 2.36-1.77l.46-1.21a.36.36 0 0 0 .01-.21A5.22 5.22 0 0 0 8.33 8.15a2.35 2.35 0 0 0-1.63-.46 2.39 2.39 0 0 0-2.16 2.63c0 .1.01.19.03.28A3.38 3.38 0 0 0 1.4 14c0 .23.02.45.06.67.02.09.1.16.19.16h14.66c.11 0 .21-.07.24-.18l-.04.21Z"
        />
        <path
          fill="#FAAE40"
          d="M19.01 10.67c-.08 0-.16 0-.23.01-.06 0-.11.04-.13.1l-.31 1.07c-.14.48-.09.93.14 1.26.21.31.56.49.99.51l1.73.1c.06 0 .11.03.14.07.03.04.03.1.02.15-.03.09-.12.16-.22.16l-1.8.1c-.96.04-2 .82-2.36 1.77l-.13.34c-.03.07.03.14.1.14h6.16c.08 0 .15-.05.17-.13a3.7 3.7 0 0 0-4.23-5.65Z"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className="size-4 shrink-0 text-foreground">
      <path d="M12 2C6.475 2 2 6.475 2 12a9.994 9.994 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.013-1.024-.013-1.862-2.512.463-3.162-.612-3.362-1.175-.113-.287-.6-1.175-1.025-1.412-.35-.188-.85-.65-.013-.663.788-.012 1.35.725 1.538 1.025.9 1.512 2.337 1.087 2.912.825.088-.65.35-1.087.638-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.087.387-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.025a9.28 9.28 0 0 1 2.5-.338c.85 0 1.7.113 2.5.338 1.912-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.588 1.025 2.687 0 3.838-2.338 4.688-4.563 4.938.363.312.675.912.675 1.85 0 1.337-.013 2.412-.013 2.75 0 .262.188.574.688.474A10.016 10.016 0 0 0 22 12c0-5.525-4.475-10-10-10Z" />
    </svg>
  );
}

type ItemProps = { item: MenuItem; path: string; narrow: boolean; onWiden: () => void };

function Item({ item, path, narrow, onWiden }: ItemProps) {
  const t = useText();
  const inside = "pages" in item && item.pages.some((page) => page.href === path);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = inside || ("href" in item && item.href === path);
  const title = t(item.title);
  if ("href" in item && item.soon) {
    const RowIcon = item.icon;
    return (
      <span
        aria-disabled="true"
        title={narrow ? `${title} (${t(item.soon)})` : undefined}
        className="flex w-full cursor-not-allowed items-center gap-3 rounded-lg text-sm font-medium text-foreground/45 select-none"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-b-2 bg-background text-foreground/40">
          <RowIcon className="size-4" />
        </span>
        <span className="md:group-data-narrow/side:sr-only">{title}</span>
        <span className="ml-auto rounded-md border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground md:group-data-narrow/side:hidden">
          {t(item.soon)}
        </span>
      </span>
    );
  }
  if ("href" in item && item.href === "/mail") return <MailNavLink active={active} narrow={narrow} />;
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
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:font-medium aria-[current=page]:text-primary"
              >
                {page.brand && <BrandLogo brand={page.brand} />}
                <span>{t(page.title)}</span>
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
