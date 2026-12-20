"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconChevronUp, DIconLogout } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { useUser } from "@/components/session-gate";
import { api, errorMessage } from "@/lib/api";
import { accountMenu } from "@/lib/menu";
import { useUnreadNews } from "@/lib/news";

const row =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium outline-none select-none data-highlighted:bg-muted";

const initials = (name: string) => {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => [...(w ?? "")][0] ?? "").join("").toLocaleUpperCase("tr");
};

export function AccountMenu() {
  const router = useRouter();
  const user = useUser();
  const unread = useUnreadNews();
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
    <div className="min-w-0 flex-1">
      {error && (
        <p role="alert" className="mb-2 px-1 text-sm text-destructive">
          {error}
        </p>
      )}
      <Menu.Root>
        <Menu.Trigger
          aria-label="Hesap menüsü"
          className="group flex w-full items-center gap-2.5 rounded-lg border border-b-2 bg-background p-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 md:group-data-narrow/side:p-0.5"
        >
          <span className="relative grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
            {initials(user.fullName)}
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background bg-red-600" />}
          </span>
          <span className="truncate md:group-data-narrow/side:hidden">{user.fullName}</span>
          <DIconChevronUp className="mr-1 ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-data-popup-open:rotate-180 md:group-data-narrow/side:hidden" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="top" align="start" sideOffset={8} className="z-10 outline-none">
            <Menu.Popup className="w-(--anchor-width) min-w-60 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none">
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold">{user.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
              {accountMenu.map((group, i) => (
                <Fragment key={i}>
                  <Menu.Separator className="my-1.5 h-px bg-border" />
                  {group.map(({ href, title, icon: Icon }) => (
                    <Menu.LinkItem key={href} closeOnClick render={<Link href={href} />} className={row}>
                      <Icon className={`size-4 ${href === "/sponsor" ? "text-pink-600 dark:text-pink-400" : ""}`} />
                      {title}
                      {href === "/news" && unread > 0 && (
                        <span className="ml-auto rounded-full bg-red-600 px-1.5 text-xs leading-5 text-white">{unread > 9 ? "9+" : unread}</span>
                      )}
                    </Menu.LinkItem>
                  ))}
                </Fragment>
              ))}
              <Menu.Separator className="my-1.5 h-px bg-border" />
              <Menu.Item onClick={logout} className={row}>
                <DIconLogout className="size-4" />
                Çıkış yap
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
