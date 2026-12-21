"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconChevronUp, DIconLogout } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { Avatar } from "@/components/avatar";
import { useUser } from "@/components/session-gate";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { accountMenu } from "@/lib/menu";
import { useUnreadNews } from "@/lib/news";
import { problemText } from "@/lib/text";

export function AccountMenu() {
  const t = useText();
  const router = useRouter();
  const user = useUser();
  const unread = useUnreadNews();
  const [error, setError] = useState<ApiError | null>(null);

  async function logout() {
    setError(null);
    try {
      await api.logout();
      router.replace("/login");
    } catch (e) {
      setError(toApiError(e));
    }
  }

  return (
    <div className="min-w-0 flex-1">
      {error && (
        <p role="alert" className="mb-2 px-1 text-sm text-destructive">
          {problemText(t, error)}
        </p>
      )}
      <Menu.Root>
        <Menu.Trigger
          aria-label={t("account.menu")}
          className="group flex w-full items-center gap-2.5 rounded-lg border border-b-2 bg-background p-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 md:group-data-narrow/side:p-0.5"
        >
          <span className="relative shrink-0">
            <Avatar user={user} className="size-7 text-xs" />
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background bg-red-600" />}
          </span>
          <span className="truncate md:group-data-narrow/side:hidden">{user.fullName}</span>
          <DIconChevronUp className="mr-1 ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-data-popup-open:rotate-180 md:group-data-narrow/side:hidden" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="top" align="start" sideOffset={8} className="z-10 outline-none">
            <Menu.Popup className={`w-(--anchor-width) min-w-60 ${menuPopup}`}>
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold">{user.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
              {accountMenu.map((group, i) => (
                <Fragment key={i}>
                  <Menu.Separator className="my-1.5 h-px bg-border" />
                  {group.map(({ href, title, icon: Icon }) => (
                    <Menu.LinkItem key={href} closeOnClick render={<Link href={href} />} className={menuRow}>
                      <Icon className={`size-4 ${href === "/sponsor" ? "text-pink-600 dark:text-pink-400" : ""}`} />
                      {t(title)}
                      {href === "/news" && unread > 0 && (
                        <span className="ml-auto rounded-full bg-red-600 px-1.5 text-xs leading-5 text-white">{unread > 9 ? "9+" : unread}</span>
                      )}
                    </Menu.LinkItem>
                  ))}
                </Fragment>
              ))}
              <Menu.Separator className="my-1.5 h-px bg-border" />
              <Menu.Item onClick={logout} className={`${menuRow} text-destructive data-highlighted:bg-destructive/10 data-highlighted:text-destructive`}>
                <DIconLogout className="size-4" />
                {t("account.logout")}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
