"use client";

import { Dialog } from "@base-ui/react/dialog";
import { DIconCheck, DIconClose, DIconDatabase, DIconRefreshCw, DIconRocket, DIconServer } from "@dokedu/icons/react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type App, type ReadinessCheck, type Resources, type AppBackup } from "@/lib/api";
import { useText } from "@/lib/language";

type Health = { supported: boolean; healthy: boolean; status: number; checkedAt: number };
type Result = { checks: ReadinessCheck[] | null; resources: Resources | null; backups: AppBackup[] | null; volumes: Awaited<ReturnType<typeof api.volumes>> | null; health: Health | null };

export function DeployPreflight({ app, onClose, onDeploy }: { app: App; onClose: () => void; onDeploy: () => Promise<void> }) {
  const t = useText();
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [now, setNow] = useState(0);

  const inspect = useCallback(async () => {
    setBusy(true); setFailed([]);
    const [readiness, resources, backups, volumes, health] = await Promise.allSettled([api.appReadiness(app.id), api.resources(300), api.appBackups(app.id), api.volumes(app.id), api.appHealth(app.id)]);
    const errors: string[] = [];
    if (readiness.status === "rejected") errors.push("readiness");
    if (resources.status === "rejected") errors.push("resources");
    if (backups.status === "rejected") errors.push("backups");
    if (health.status === "rejected") errors.push("health");
    if (volumes.status === "rejected") errors.push("volumes");
    setFailed(errors);
    setResult({
      checks: readiness.status === "fulfilled" ? readiness.value.checks : null,
      resources: resources.status === "fulfilled" ? resources.value : null,
      backups: backups.status === "fulfilled" ? backups.value : null,
      volumes: volumes.status === "fulfilled" ? volumes.value : null,
      health: health.status === "fulfilled" ? health.value : null,
    });
    setNow(Date.now() / 1000);
    setBusy(false);
  }, [app.id]);
  useEffect(() => { const timer = window.setTimeout(() => void inspect(), 0); return () => window.clearTimeout(timer); }, [inspect]);

  const disk = result?.resources?.current.Disk ?? -1;
  const blocked = result?.checks?.some(check => check.status === "error") ?? false;
  const stop = blocked || disk >= 95 || result?.health?.supported && result.health.healthy === false;
  const cpu = result?.resources?.current.CPU ?? -1;
  const ram = result?.resources?.current.RAM ?? -1;
  const oldBackup = result?.volumes?.some(volume => {
    const latest = result.backups?.filter(backup => backup.volumeId === volume.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    return !latest || now - latest.createdAt > 86400;
  }) ?? false;
  const attention = failed.length > 0 || disk >= 85 || cpu >= 90 || ram >= 90 || !result?.health?.supported || oldBackup || (result?.volumes?.length ?? 0) > (result?.backups?.length ?? 0);
  const warning = stop || attention;

  return <Dialog.Root open onOpenChange={open => !open && onClose()}><Dialog.Portal>
    <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs" />
    <Dialog.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
      <Dialog.Popup className="w-full max-w-2xl rounded-2xl border bg-popover p-5 text-popover-foreground shadow-2xl outline-none sm:p-6">
        <div className="flex items-start gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${warning ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-primary/10 text-primary"}`}><DIconRocket className="size-5" /></span>
          <div className="min-w-0 flex-1"><Dialog.Title className="text-xl font-bold tracking-tight">{t("readiness.title")}</Dialog.Title><Dialog.Description className="mt-1 text-sm text-muted-foreground"><span className="font-semibold text-foreground">{app.name}</span>{" · "}<span className={`font-semibold ${stop ? "text-destructive" : warning ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>{t(stop ? "readiness.status.error" : warning ? "readiness.status.warning" : "readiness.status.ready")}</span></Dialog.Description></div>
          <Button variant="outline" size="icon" aria-label={t("action.retry")} title={t("action.retry")} disabled={busy || deploying} onClick={() => void inspect()}><DIconRefreshCw className={busy ? "motion-safe:animate-spin" : ""} /></Button>
          <Button variant="ghost" size="icon" aria-label={t("action.close")} onClick={onClose}><DIconClose /></Button>
        </div>
        {busy ? <div aria-busy="true" aria-label={t("loading")} className="mt-5 space-y-3"><span className="sr-only">{t("loading")}</span><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-24 rounded-xl" /></div> : !result ? <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm"><p>{t("readiness.failed")}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void inspect()}><DIconRefreshCw />{t("action.retry")}</Button></div> : <div className="mt-5 space-y-3">
          <section className="rounded-xl border bg-muted/20 p-4"><h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><DIconServer className="size-4 text-primary" />{t("menu.monitoring")}</h3>{result.resources ? <div className="grid grid-cols-3 gap-2 text-sm"><Metric label={t("monitor.cpu")} value={result.resources.current.CPU < 0 ? "—" : `${result.resources.current.CPU.toFixed(0)}%`} /><Metric label={t("monitor.ram")} value={result.resources.current.RAM < 0 ? "—" : `${result.resources.current.RAM.toFixed(0)}%`} /><Metric label={t("monitor.disk")} value={disk < 0 ? "—" : `${disk.toFixed(0)}%`} /></div> : <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{t("readiness.failed")}</p>}</section>
          <section className="rounded-xl border p-4"><h3 className="mb-3 text-sm font-bold">{t("readiness.title")}</h3>{result.checks ? <ul className="space-y-2.5">{result.checks.map(check => <li key={check.code} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0 last:pb-0"><span className="font-medium">{t(`readiness.check.${check.code}`)}</span><span className={`font-semibold ${check.status === "error" ? "text-destructive" : check.status === "warning" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{t(`readiness.status.${check.status}`)}</span></li>)}</ul> : <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{t("readiness.failed")}</p>}</section>
          <section className="rounded-xl border p-4"><h3 className="mb-2 text-sm font-bold">{t("app.health")}</h3><p className={`text-sm font-semibold ${result.health?.healthy ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>{!result.health?.supported ? t("readiness.status.info") : result.health.healthy ? `${t("readiness.status.ready")}${result.health.status ? ` · HTTP ${result.health.status}` : ""}` : t("readiness.status.error")}</p>{result.health?.supported && <p className="mt-1 text-xs text-muted-foreground">{new Date(result.health.checkedAt * 1000).toLocaleString()}</p>}</section>
          <section className="rounded-xl border p-4 text-sm"><h3 className="mb-2 flex items-center gap-2 font-bold"><DIconDatabase className="size-4 text-primary" />{t("appBackup.title")}</h3>{result.backups && result.volumes ? <><p className="font-medium">{result.backups.length ? `${result.backups.length} · ${t("appBackup.history")}` : t("appBackup.empty")}</p>{result.volumes.map(volume => { const latest = result.backups!.filter(backup => backup.volumeId === volume.id).sort((a,b) => b.createdAt-a.createdAt)[0]; const stale = latest && now - latest.createdAt > 86400; return <p key={volume.id} className={`mt-1 text-xs ${!latest || stale ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{volume.mountPath}{": "}{latest ? `${new Date(latest.createdAt * 1000).toLocaleString()}${stale ? ` · ${t("preflight.stale")}` : ""}` : t("preflight.noBackup")}</p>; })}</> : <p>{t("readiness.failed")}</p>}</section>
          {warning && <p role="status" className={`rounded-xl border p-4 text-sm font-semibold ${stop ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300"}`}>{t(stop ? "preflight.stop" : "preflight.attention")}{disk >= 85 && ` ${t("monitor.disk")}: ${disk.toFixed(0)}%.`}{cpu >= 90 && ` CPU: ${cpu.toFixed(0)}%.`}{ram >= 90 && ` RAM: ${ram.toFixed(0)}%.`}</p>}
        </div>}
        <footer className="mt-5 flex flex-wrap justify-end gap-2 border-t pt-4"><Button variant="outline" onClick={onClose}>{t("action.cancel")}</Button><Button disabled={busy || deploying} onClick={async () => { setDeploying(true); try { await onDeploy(); } finally { setDeploying(false); } }}><DIconCheck />{t("app.deploy")}</Button></footer>
      </Dialog.Popup>
    </Dialog.Viewport>
  </Dialog.Portal></Dialog.Root>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-lg bg-muted/50 px-2.5 py-2"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-0.5 font-semibold tabular-nums">{value}</p></div>; }
