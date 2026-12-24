"use client";

import { DIconClose, DIconHeart } from "@dokedu/icons/react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { useStored } from "@/lib/stored";

const load = () => api.advancedSettings().catch(() => null);

export function SupportNotice() {
  const t = useText();
  const { data: settings } = useLoaded(load);
  const [dismissed, dismiss] = useStored("support-notice-dismissed");
  const cookieDismissed = typeof document !== "undefined" && document.cookie.split("; ").includes("surn_support_notice=closed");

  function close() {
    document.cookie = "surn_support_notice=closed; Max-Age=31536000; Path=/; SameSite=Lax";
    dismiss("yes");
  }

  if (!settings || settings.sponsorshipReminders !== "enabled" || dismissed === "yes" || cookieDismissed) return null;

  const title = t("sponsor.noticeTitle");
  return (
    <section aria-label={title} className="relative rounded-xl border border-pink-500/20 bg-pink-500/5 p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 md:group-data-narrow/side:border-0 md:group-data-narrow/side:bg-transparent md:group-data-narrow/side:p-0">
      <div className="hidden md:group-data-narrow/side:block">
        <Link href="/sponsor" title={title} aria-label={title} className={buttonVariants({ variant: "outline", size: "icon" })}>
          <DIconHeart className="text-pink-600 dark:text-pink-400" />
        </Link>
        <Button variant="outline" size="icon-xs" className="absolute -top-2 -right-2 bg-sidebar text-muted-foreground" aria-label={t("sponsor.dismissNotice")} onClick={close}>
          <DIconClose />
        </Button>
      </div>
      <div className="md:group-data-narrow/side:hidden">
        <div className="mb-2 flex items-start gap-2 text-pink-700 dark:text-pink-300">
          <DIconHeart className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 flex-1 text-sm leading-5 font-medium">{title}</p>
          <Button variant="outline" size="icon-sm" className="-mt-1 -mr-1 size-7 shrink-0 rounded-full border-pink-500/20 bg-background/80 text-muted-foreground hover:text-foreground" aria-label={t("sponsor.dismissNotice")} onClick={close}>
            <DIconClose className="size-3.5" />
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("sponsor.noticeText")}</p>
        <Link href="/sponsor" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-3 w-full" })}>
          {t("sponsor.noticeAction")}
        </Link>
      </div>
    </section>
  );
}
