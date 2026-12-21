"use client";

import { DIconArrowDashedRotateClockwise, DIconClose } from "@dokedu/icons/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { releasePath } from "@/lib/releases";
import { useStored } from "@/lib/stored";

const load = () => api.updateNotice().catch(() => null);
const everyMinute = () => 60_000;

export function UpdateNotice() {
  const t = useText();
  const { data: release } = useLoaded(load, everyMinute);
  const [dismissed, dismiss] = useStored("update-dismissed");
  if (!release || release.upToDate || !release.latestVersion || dismissed === release.latestVersion) return null;

  const title = t("updates.noticeTitle");
  const href = releasePath(release.releaseId);
  return (
    <section aria-label={title} className="relative rounded-xl border border-primary/20 bg-primary/5 p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 md:group-data-narrow/side:border-0 md:group-data-narrow/side:bg-transparent md:group-data-narrow/side:p-0">
      <div className="hidden md:group-data-narrow/side:block">
        <a href={href} title={t("updates.available", { version: release.latestVersion })} aria-label={t("updates.available", { version: release.latestVersion })} className={buttonVariants({ variant: "outline", size: "icon", className: "relative" })}>
          <DIconArrowDashedRotateClockwise />
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary ring-2 ring-sidebar" />
        </a>
      </div>
      <div className="md:group-data-narrow/side:hidden">
        <div role="status">
          <div className="mb-2 flex min-h-5 items-center gap-2 pr-5 text-primary">
            <DIconArrowDashedRotateClockwise className="size-4 shrink-0" />
            <p className="text-sm leading-5 font-medium">{title}</p>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{t("updates.noticeText", { version: release.latestVersion })}</p>
        </div>
        <Button variant="ghost" size="icon-xs" className="absolute top-2 right-2 text-muted-foreground" aria-label={t("updates.dismissNotice")} onClick={() => dismiss(release.latestVersion)}>
          <DIconClose />
        </Button>
        <a href={href} className={buttonVariants({ variant: "outline", size: "sm", className: "mt-3 w-full" })}>
          {t("updates.viewUpdate")}
        </a>
      </div>
    </section>
  );
}
