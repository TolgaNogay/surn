"use client";

import { DIconGitCommit, DIconHistory, DIconUndo } from "@dokedu/icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app";
import { EmptyPage } from "@/components/empty-page";
import { FormDialog } from "@/components/form-dialog";
import { SettingsCard } from "@/components/settings-card";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { api, appPath, type Deployment } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { deploymentStatus } from "@/lib/status";

export function Rollback() {
  const t = useText();
  const router = useRouter();
  const { language } = useLanguage();
  const { app, deployments, reload } = useApp();
  const [target, setTarget] = useState<Deployment | null>(null);

  const live = deployments.find((d) => d.status === "live");
  const candidates = deployments.filter((d) => d.status === "superseded" && d.commit !== "");

  function formatTime(unix: number) {
    return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(unix * 1000);
  }

  async function confirmRollback() {
    if (!target) return;
    await api.rollback(app.id, target.id);
    setTarget(null);
    await reload();
    router.push(appPath(app.id, "deployments"));
  }

  return (
    <>
      <SettingsCard title={t("rollback.current")}>
        {live ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge {...deploymentStatus(live)} />
                {live.commit && (
                  <code className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs">
                    <DIconGitCommit className="size-3.5 text-muted-foreground" />
                    {live.commit.slice(0, 7)}
                  </code>
                )}
                {live.rollbackFrom ? (
                  <span className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
                    {t("deployment.rollbackFrom", { id: live.rollbackFrom })}
                  </span>
                ) : null}
              </div>
              <p className="text-sm font-medium">{live.message || t("deployment.number", { id: live.id })}</p>
              <p className="text-xs text-muted-foreground">{formatTime(live.createdAt)}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("app.emptyTitle")}</p>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">{t("rollback.note")}</p>
      </SettingsCard>

      {candidates.length === 0 ? (
        <EmptyPage icon={DIconHistory} title={t("rollback.emptyTitle")} text={t("rollback.emptyText")} />
      ) : (
        <SettingsCard title={t("rollback.history")}>
          {candidates.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs">
                    <DIconGitCommit className="size-3.5 text-muted-foreground" />
                    {item.commit.slice(0, 7)}
                  </code>
                  <span className="text-xs text-muted-foreground">{t("deployment.number", { id: item.id })}</span>
                  {item.rollbackFrom ? (
                    <span className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
                      {t("deployment.rollbackFrom", { id: item.rollbackFrom })}
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-sm font-medium">{item.message || t("deployment.number", { id: item.id })}</p>
                <p className="text-xs text-muted-foreground">{formatTime(item.createdAt)}</p>
              </div>
              <Button variant="outline" onClick={() => setTarget(item)}>
                <DIconUndo />
                {t("rollback.restore")}
              </Button>
            </div>
          ))}
        </SettingsCard>
      )}

      {target && (
        <FormDialog
          icon={DIconUndo}
          title={t("rollback.confirmTitle")}
          text={t("rollback.confirmText", { commit: target.commit.slice(0, 7) })}
          submitLabel={t("rollback.confirmAction")}
          onSubmit={confirmRollback}
          onClose={() => setTarget(null)}
        >
          {() => (
            <div className="rounded-xl border bg-muted/40 p-3.5 text-sm">
              <p className="font-medium">{target.message || t("deployment.number", { id: target.id })}</p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {target.commit.slice(0, 7)} · {formatTime(target.createdAt)}
              </p>
            </div>
          )}
        </FormDialog>
      )}
    </>
  );
}
