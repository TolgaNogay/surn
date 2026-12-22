"use client";

import { DIconCalendar, DIconPlay, DIconPlus } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError, type AppTask } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { problemText } from "@/lib/text";

type Draft = Omit<AppTask, "appId">;
const initial: Draft = { id: 0, name: "", command: "", cron: "0 * * * *", timezone: "UTC", timeoutSec: 300, enabled: true };

export function AppTasks() {
  const { app } = useApp();
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(useCallback(() => api.appTasks(app.id), [app.id]), () => 5000);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<AppTask | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const unsupported = (app.serverId ?? 0) > 0 || app.sourceType === "compose";
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  const zones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
  if (editing && !zones.includes(editing.timezone)) zones.unshift(editing.timezone);
  const patch = (change: Partial<Draft>) => setEditing(value => value && { ...value, ...change });

  return <div className="space-y-5">
    <SettingsCard title={t("section.schedule")}>
      <div className="space-y-3">
        <p className="text-sm leading-6 text-muted-foreground">{t("task.description")}</p>
        {unsupported && <p className="text-sm text-muted-foreground">{t("error.task_unsupported")}</p>}
        <Button disabled={unsupported} onClick={() => setEditing({ ...initial })}><DIconPlus />{t("task.add")}</Button>
      </div>
    </SettingsCard>
    <FormError problem={failure} />
    {data.tasks.length === 0 ? <EmptyPage icon={DIconCalendar} title={t("task.empty")} text={t("task.emptyText")} /> :
      <SettingsCard title={t("task.list")}>
        {data.tasks.map(task => {
          const running = busy === task.id || data.runs.some(run => run.taskId === task.id && run.status === "running");
          return <div key={task.id} className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">{task.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{t(task.enabled ? "task.enabled" : "task.disabled")}</span></p>
              <p className="font-mono text-xs text-muted-foreground">{`${task.cron} · ${task.timezone}`}</p>
              <pre className="max-w-full overflow-x-auto text-xs">{task.command}</pre>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={running || app.live !== "running" || unsupported} onClick={async () => {
                setBusy(task.id); setFailure(null);
                try { await api.runAppTask(app.id, task.id); } catch (e) { setFailure(toApiError(e)); }
                finally { setBusy(null); await reload(); }
              }}><DIconPlay />{t(running ? "task.running" : "task.run")}</Button>
              <Button size="sm" variant="outline" disabled={running || unsupported} onClick={() => setEditing({ ...task })}>{t("githubInt.edit")}</Button>
              <Button size="sm" variant="destructive" disabled={running} onClick={() => setDeleting(task)}>{t("profile.remove")}</Button>
            </div>
          </div>;
        })}
      </SettingsCard>}
    <SettingsCard title={t("task.history")}>
      {data.runs.length === 0 ? <p className="text-sm text-muted-foreground">{t("task.noRuns")}</p> : data.runs.map(run => <details key={run.id} className="space-y-3">
        <summary className="cursor-pointer text-sm"><span className="font-medium">{data.tasks.find(task => task.id === run.taskId)?.name}</span>{" · "}{t(run.status === "running" ? "task.running" : run.status === "succeeded" ? "task.succeeded" : "task.failed")}{" · "}<time dateTime={new Date(run.startedAt * 1000).toISOString()}>{new Date(run.startedAt * 1000).toLocaleString(language)}</time></summary>
        {run.problem && <p className="text-sm text-destructive">{problemText(t, { code: run.problem })}</p>}
        <pre className="max-h-80 overflow-auto rounded-xl bg-muted p-3 font-mono text-xs whitespace-pre-wrap">{run.output || t("task.noOutput")}</pre>
      </details>)}
    </SettingsCard>
    {editing && <FormDialog icon={DIconCalendar} title={t(editing.id ? "task.edit" : "task.add")} text={t("task.formText")} submitLabel={t("action.save")} onClose={() => setEditing(null)} onSubmit={async () => { await api.saveAppTask(app.id, editing); setEditing(null); await reload(); }}>
      {errors => <>
        <Field name="name" label={t("resource.name")} value={editing.name} onChange={e => patch({ name: e.target.value })} error={errors.name} required />
        <Field name="command" label={t("task.command")} value={editing.command} onChange={e => patch({ command: e.target.value })} error={errors.command} multiline={3} maxLength={8192} required />
        <Field name="cron" label={t("task.cron")} value={editing.cron} onChange={e => patch({ cron: e.target.value })} error={errors.cron} hint={t("task.cronHint")} required />
        <div className="space-y-2"><p className="text-sm font-medium">{t("backupSettings.timezone")}</p><ChoiceMenu label={t("backupSettings.timezone")} className="w-full" value={editing.timezone} options={zones.map(zone => [zone, zone])} onChange={timezone => patch({ timezone })} />{errors.timezone && <p className="text-sm text-destructive">{errors.timezone}</p>}</div>
        <Field name="timeoutSec" label={t("task.timeout")} type="number" min={5} max={3600} value={String(editing.timeoutSec)} onChange={e => patch({ timeoutSec: Number(e.target.value) })} error={errors.timeoutSec} required />
        <div className="space-y-2"><p className="text-sm font-medium">{t("task.scheduleState")}</p><ChoiceMenu label={t("task.scheduleState")} className="w-full" value={String(editing.enabled)} options={[["true", t("task.enabled")], ["false", t("task.disabled")]]} onChange={enabled => patch({ enabled: enabled === "true" })} /></div>
      </>}
    </FormDialog>}
    {deleting && <FormDialog icon={DIconCalendar} title={t("task.delete")} text={t("task.deleteText")} submitLabel={t("action.confirmDelete")} submitVariant="destructive" onClose={() => setDeleting(null)} onSubmit={async () => { await api.deleteAppTask(app.id, deleting.id); setDeleting(null); await reload(); }}>{() => <p className="text-sm">{deleting.name}</p>}</FormDialog>}
  </div>;
}
