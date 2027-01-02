"use client";

import { DIconDatabase, DIconShieldAlert, DIconUndo } from "@dokedu/icons/react";
import Link from "next/link";
import { useApp } from "@/components/app";
import { buttonVariants } from "@/components/ui/button";
import { appPath, type Deployment } from "@/lib/api";
import { useText } from "@/lib/language";
import { problemText } from "@/lib/text";

export function RecoveryPlan({ failed, live }: { failed: Deployment; live?: Deployment }) {
  const t = useText();
  const { app } = useApp();
  return <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5">
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-400"><DIconShieldAlert className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">{t("recovery.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("deployment.number", { id: failed.id })}{failed.commit ? ` · ${failed.commit.slice(0, 7)}` : ""}</p>
        <div className="mt-3 rounded-xl border border-amber-500/20 bg-background/60 p-3">
          <p className="text-sm font-semibold">{failed.message || t("recovery.failed")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{failed.problem ? problemText(t, { code: failed.problem }) : t("recovery.failed")}</p>
          {failed.problem && <code className="mt-2 block break-all font-mono text-xs text-muted-foreground">{failed.problem}</code>}
        </div>
        <ol className="mt-4 space-y-2 text-sm">
          <li><span className="font-semibold">{"1."}</span> {live ? t("recovery.live", { id: live.id }) : t("recovery.noLive")}</li>
          <li><span className="font-semibold">{"2."}</span> {t("recovery.rollbackStep")}</li>
          <li><span className="font-semibold">{"3."}</span> {t("recovery.backupStep")}</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={appPath(app.id, "rollback")} className={buttonVariants({ variant: "outline", size: "sm" })}><DIconUndo />{t("rollback.restore")}</Link>
          <Link href={appPath(app.id, "backups")} className={buttonVariants({ variant: "ghost", size: "sm" })}><DIconDatabase />{t("appBackup.title")}</Link>
        </div>
      </div>
    </div>
  </section>;
}
