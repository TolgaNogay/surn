"use client";

import { DIconDatabase, DIconDownload, DIconPlus, DIconUndo } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { EmptyPage } from "@/components/empty-page";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, type AppBackup } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

type Action = { kind: "create" } | { kind: "restore" | "verify" | "delete"; backup: AppBackup };

export function AppBackups() {
  const { app } = useApp();
  const t = useText();
  const { language } = useLanguage();
  const backups = useLoaded(useCallback(() => api.appBackups(app.id), [app.id]));
  const volumes = useLoaded(useCallback(() => api.volumes(app.id), [app.id]));
  const [action, setAction] = useState<Action | null>(null);
  const [volume, setVolume] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const unsupported = (app.serverId ?? 0) > 0 || app.sourceType === "compose";
  const stopped = app.live === "stopped" || app.live === "none";
  const canCreate = !unsupported && stopped && !!volumes.data?.length;

  if (backups.error && !backups.data) return <LoadError problem={backups.error} onRetry={backups.reload} />;
  if (volumes.error && !volumes.data) return <LoadError problem={volumes.error} onRetry={volumes.reload} />;
  if (!backups.data || !volumes.data) return <p className="text-sm text-muted-foreground">{t("loading")}</p>;

  function open(next: Action) {
    setPassword(""); setMessage(""); setAction(next);
    setVolume(String(volumes.data?.[0]?.id ?? ""));
  }

  return <div className="space-y-5">
    <SettingsCard title={t("appBackup.title")}>
      <div className="space-y-3">
        <p className="text-sm leading-6 text-muted-foreground">{t("appBackup.description")}</p>
        <p className="text-sm leading-6 text-muted-foreground">{t("appBackup.scope")}</p>
        {unsupported ? <p role="status" className="text-sm text-muted-foreground">{t("error.app_backup_unsupported")}</p>
          : !stopped && <p role="status" className="text-sm text-muted-foreground">{t("error.app_backup_stop_required")}</p>}
        <Button disabled={!canCreate || busy} onClick={() => open({ kind: "create" })}><DIconPlus />{t("appBackup.create")}</Button>
      </div>
    </SettingsCard>
    {message && <p role="status" className="text-sm text-primary">{message}</p>}
    {backups.data.length === 0 ? <EmptyPage icon={DIconDatabase} title={t("appBackup.empty")} text={t(volumes.data.length ? "appBackup.emptyText" : "appBackup.noVolumes")} />
      : <SettingsCard title={t("appBackup.history")}>
        {backups.data.map(backup => {
          const available = volumes.data!.some(v => v.id === backup.volumeId);
          return <div key={backup.id} className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium break-words">{`#${backup.id} · ${backup.volumeName}`}</p>
              <p className="text-xs text-muted-foreground"><time dateTime={new Date(backup.createdAt * 1000).toISOString()}>{new Date(backup.createdAt * 1000).toLocaleString(language)}</time>{` · ${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(backup.size / 1048576)} MiB`}</p>
              <p className="font-mono text-xs break-all text-muted-foreground">{backup.mountPath}</p>
              {!available && <p className="text-xs text-muted-foreground">{t("appBackup.volumeRemoved")}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={api.appBackupDownloadUrl(app.id, backup.id)} download className={cn(buttonVariants({ variant: "outline", size: "sm" }))}><DIconDownload />{t("appBackup.download")}</a>
              <Button variant="outline" size="sm" disabled={busy || unsupported} onClick={() => open({ kind: "verify", backup })}><DIconDatabase />{t("appBackup.verify")}</Button>
              <Button variant="outline" size="sm" disabled={busy || unsupported || !stopped || !available} onClick={() => open({ kind: "restore", backup })}><DIconUndo />{t("appBackup.restore")}</Button>
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => open({ kind: "delete", backup })}>{t("profile.remove")}</Button>
            </div>
          </div>;
        })}
      </SettingsCard>}
    {action && <FormDialog
      icon={DIconDatabase}
      title={t(action.kind === "create" ? "appBackup.create" : action.kind === "restore" ? "appBackup.restore" : action.kind === "verify" ? "appBackup.verify" : "appBackup.delete")}
      text={t(action.kind === "create" ? "appBackup.createText" : action.kind === "restore" ? "appBackup.restoreText" : action.kind === "verify" ? "appBackup.verifyText" : "appBackup.deleteText")}
      submitLabel={t(busy ? "appBackup.working" : action.kind === "create" ? "appBackup.create" : action.kind === "restore" ? "appBackup.restore" : action.kind === "verify" ? "appBackup.verify" : "action.confirmDelete")}
      submitVariant={action.kind === "create" || action.kind === "verify" ? "default" : "destructive"}
      submitDisabled={busy || (action.kind === "create" ? !volume : action.kind === "restore" ? !password : false)}
      onClose={() => { if (!busy) setAction(null); }}
      onSubmit={async () => {
        setBusy(true);
        try {
          if (action.kind === "create") await api.createAppBackup(app.id, Number(volume));
          else if (action.kind === "restore") await api.restoreAppBackup(app.id, action.backup.id, password);
          else if (action.kind === "verify") await api.verifyAppBackup(app.id, action.backup.id);
          else await api.deleteAppBackup(app.id, action.backup.id);
          setMessage(t(action.kind === "create" ? "appBackup.created" : action.kind === "restore" ? "appBackup.restored" : action.kind === "verify" ? "appBackup.verified" : "appBackup.deleted"));
          setAction(null);
        } finally {
          setBusy(false);
          await backups.reload();
        }
      }}>
      {errors => action.kind === "create" ? <div className="space-y-2"><p className="text-sm font-medium">{t("appBackup.volume")}</p><ChoiceMenu label={t("appBackup.volume")} className="w-full" value={volume} onChange={setVolume} options={volumes.data!.map(v => [String(v.id), `${v.name} (${v.mountPath})`])} /></div>
        : <div className="space-y-4"><p className="text-sm">{`#${action.backup.id} · ${action.backup.volumeName}`}</p>{action.kind === "restore" && <PasswordInput name="password" label={t("appBackup.password")} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} error={errors.password} required />}</div>}
    </FormDialog>}
  </div>;
}
