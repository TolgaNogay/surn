"use client";

import { DIconActivity, DIconBox, DIconFolderGit, DIconLogs, DIconPackageOpen, DIconPlus, DIconRefreshCw, DIconSettings, DIconShieldAlert } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyPage } from "@/components/empty-page";
import { FormError } from "@/components/auth-shell";
import { LoadError } from "@/components/load-error";
import { ProjectDialog } from "@/components/project-dialog";
import { ProjectTable } from "@/components/project-table";
import { StatusBadge } from "@/components/status-badge";
import { TwoFactorReminder } from "@/components/two-factor-reminder";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, appPath, environmentPath, toApiError, type ApiError } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { deploymentStatus, isBusy } from "@/lib/status";
import { timeAgo } from "@/lib/time";

type DashboardVisibility = { health: boolean; stats: boolean; projects: boolean; recent: boolean };
const defaultDashboardVisibility: DashboardVisibility = { health: true, stats: true, projects: true, recent: true };
const dashboardVisibilityKey = "surn.dashboard-visibility";

function DashboardPreferences({
  open,
  setOpen,
  visible,
  setVisible,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  visible: DashboardVisibility;
  setVisible: (next: DashboardVisibility) => void;
}) {
  const t = useText();
  const rootRef = useRef<HTMLDivElement>(null);
  const items: [keyof DashboardVisibility, string][] = [
    ["health", t("overview.serverHealth")],
    ["stats", t("overview.systemStatus")],
    ["projects", t("menu.projects")],
    ["recent", t("overview.recent")],
  ];
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open, setOpen]);
  return (
    <div ref={rootRef} className="relative z-10">
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
        <DIconSettings className="size-3.5" />
        {t("overview.customize")}
      </Button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t("overview.chooseCards")}</p>
          <div className="space-y-2">
            {items.map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/60">
                <input
                  type="checkbox"
                  checked={visible[key]}
                  onChange={(event) => setVisible({ ...visible, [key]: event.target.checked })}
                  className="size-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Overview() {
  const t = useText();
  const router = useRouter();
  const { data: projects, error, reload } = useLoaded(api.projects);
  const loadApps = useCallback(async () => {
    if (!projects) return [];
    const lists = await Promise.all(projects.flatMap((project) => project.environments.map((environment) => api.apps(environment.id))));
    return lists.flat();
  }, [projects]);
  const { data: apps } = useLoaded(loadApps);
  const [creating, setCreating] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [visible, setVisible] = useState<DashboardVisibility>(() => {
    if (typeof window === "undefined") return defaultDashboardVisibility;
    try {
      const saved = JSON.parse(localStorage.getItem(dashboardVisibilityKey) ?? "null") as Partial<DashboardVisibility> | null;
      return saved ? { ...defaultDashboardVisibility, ...saved } : defaultDashboardVisibility;
    } catch {
      return defaultDashboardVisibility;
    }
  });
  useEffect(() => {
    localStorage.setItem(dashboardVisibilityKey, JSON.stringify(visible));
  }, [visible]);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <TwoFactorReminder />
      <div className="flex justify-end">
        <DashboardPreferences open={preferencesOpen} setOpen={setPreferencesOpen} visible={visible} setVisible={setVisible} />
      </div>
      {visible.health && <ServerHealth />}
      {error && <LoadError problem={error} onRetry={reload} />}
      {projects?.length === 0 && (
        <EmptyPage
          icon={DIconPackageOpen}
          title={t("projects.emptyTitle")}
          text={t("overview.emptyText")}
          action={
            <Link href="/projects" className={buttonVariants({ size: "lg", className: "px-3" })}>
              <DIconPlus />
              {t("overview.goToProjects")}
            </Link>
          }
        />
      )}
      {projects && projects.length > 0 && (
        <div className="mt-2 space-y-8">
          {visible.stats && <OverviewStatus projects={projects.length} resources={projects.reduce((total, project) => total + project.resources, 0)} running={apps?.filter((app) => app.live === "running").length} attention={apps?.filter((app) => app.live === "stopped" || app.latest === "failed").length} />}
          <div className="space-y-8">
            <div className="min-w-0 space-y-8">
              {visible.projects && <section className="space-y-3">
                <div className="flex h-8 items-center gap-1">
                  <h2 className="font-semibold">{t("menu.projects")}</h2>
                  <Button variant="ghost" size="icon" aria-label={t("projects.new")} title={t("projects.new")} onClick={() => setCreating(true)}>
                    <DIconPlus />
                  </Button>
                </div>
                <ProjectTable projects={projects} onChanged={reload} />
              </section>}
              {visible.recent && <RecentDeployments />}
            </div>
          </div>
        </div>
      )}
      {creating && (
        <ProjectDialog onClose={() => setCreating(false)} onCreated={(project) => router.push(environmentPath(project.environments[0].id))} />
      )}
    </div>
  );
}

function ServerHealth() {
  const t = useText();
  const { language } = useLanguage();
  const resources = useLoaded(useCallback(() => api.resources(900), []), () => 15_000);
  const server = useLoaded(api.server);
  const current = resources.data?.current;
  const thresholds = resources.data?.thresholds ?? { warning: 80, critical: 90 };
  const values = [current?.CPU, current?.RAM, current?.Disk].filter((value): value is number => value !== undefined && value >= 0);
  const critical = server.data?.docker === false || values.some((value) => value >= thresholds.critical);
  const warning = !critical && values.some((value) => value >= thresholds.warning);
  const tone = critical ? "text-red-700 dark:text-red-300" : warning ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300";
  const label = critical ? t("overview.healthCritical") : warning ? t("overview.healthWarning") : t("overview.healthGood");
  const reload = () => {
    void Promise.all([resources.reload(), server.reload()]);
  };
  const metrics = [
    ["cpu", "CPU", current?.CPU],
    ["ram", "RAM", current?.RAM],
    ["disk", t("monitor.disk"), current?.Disk],
  ] as const;
  return (
    <section className="rounded-xl border border-b-2 bg-card px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="font-semibold">{t("overview.serverHealth")}</h2>
          <span className={`text-sm font-medium ${tone}`}>{label}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {current?.At ? t("overview.lastChecked", { time: new Date(current.At * 1000).toLocaleTimeString(language) }) : t("loading")}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={reload} disabled={resources.data === undefined && server.data === undefined}>
            <DIconRefreshCw className="size-3.5" />
            {t("overview.checkNow")}
          </Button>
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {metrics.map(([id, name, value]) => {
          const percent = value !== undefined && value >= 0 ? Math.min(100, value) : null;
          return (
            <Link key={id} href={`/monitoring/resources#${id}`} className="block space-y-2 rounded-lg p-2 -m-2 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{name}</span>
                <span className="font-medium tabular-nums">{percent === null ? "—" : `${percent.toFixed(0)}%`}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
                <div className={`h-full rounded-full transition-[width] duration-500 ${percent !== null && percent >= thresholds.critical ? "bg-red-500" : percent !== null && percent >= thresholds.warning ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${percent ?? 0}%` }} />
              </div>
            </Link>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-2 text-xs text-muted-foreground">
        <span>{t("overview.dockerStatus")}{":"} <strong className={server.data?.docker ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{server.data ? t(server.data.docker ? "overview.serverReady" : "status.unknown") : "—"}</strong></span>
        <Link href="/monitoring/resources" className="font-medium text-foreground underline-offset-4 hover:underline">{t("overview.openHealthDetails")}</Link>
      </div>
    </section>
  );
}

function OverviewStatus({ projects, resources, running, attention }: { projects: number; resources: number; running?: number; attention?: number }) {
  const t = useText();
  const cards = [
    { label: t("overview.projectsCount"), value: projects, icon: DIconFolderGit, href: "/projects", tone: "text-sky-700 bg-sky-500/10 dark:text-sky-300", hint: "" },
    { label: t("overview.resourcesCount"), value: resources, icon: DIconBox, href: "/projects", tone: "text-violet-700 bg-violet-500/10 dark:text-violet-300", hint: "" },
    { label: t("overview.runningCount"), value: running ?? "—", icon: DIconActivity, href: "/projects", tone: "text-emerald-700 bg-emerald-500/10 dark:text-emerald-300", hint: "" },
    { label: t("overview.attentionCount"), value: attention ?? "—", icon: DIconShieldAlert, href: "/projects?attention=1", tone: "text-amber-700 bg-amber-500/10 dark:text-amber-300", hint: t("overview.attentionHint") },
  ];
  return (
    <section aria-label={t("overview.systemStatus")} className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(13rem,0.7fr)]">
      {cards.map((card) => (
        <Link key={card.label} href={card.href} className="group flex min-h-24 items-center gap-4 rounded-xl border bg-card px-4 py-4 transition-colors hover:border-primary/25 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-5">
          <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${card.tone}`}><card.icon className="size-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-muted-foreground">{card.label}</span>
            <span className="mt-1 block text-2xl leading-none font-semibold tracking-tight">{card.value}</span>
            {card.hint && <span className="mt-1 block truncate text-[11px] text-muted-foreground">{card.hint}</span>}
          </span>
        </Link>
      ))}
    </section>
  );
}

const loadRecent = async () => ({ list: await api.recentDeployments(), now: Date.now() / 1000 });

function RecentDeployments() {
  const t = useText();
  const { language } = useLanguage();
  const { data, reload } = useLoaded(loadRecent, ({ list }) => (list.some((d) => isBusy(d.status)) ? 3000 : 10_000));
  const [busyApp, setBusyApp] = useState<number | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("surn:deployment-changed", refresh);
    return () => window.removeEventListener("surn:deployment-changed", refresh);
  }, [reload]);
  async function redeploy(appId: number) {
    setBusyApp(appId);
    setFailure(null);
    try {
      await api.deploy(appId);
      window.dispatchEvent(new Event("surn:deployment-changed"));
      await reload();
    } catch (error) {
      setFailure(toApiError(error));
    } finally {
      setBusyApp(null);
    }
  }
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex h-8 items-center justify-between gap-3"><h2 className="font-semibold">{t("overview.recent")}</h2></div>
      {failure && <FormError problem={failure} />}
      {data?.list.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t("overview.noRecent")}</p>}
      {data && data.list.length > 0 && (
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {data.list.slice(0, 5).map((d) => (
            (() => {
              const elapsed = Math.max(0, (d.finishedAt || data.now) - d.createdAt);
              const elapsedText = elapsed < 60
                ? new Intl.NumberFormat(language, { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 0 }).format(elapsed)
                : new Intl.NumberFormat(language, { style: "unit", unit: "minute", unitDisplay: "short", maximumFractionDigits: 1 }).format(elapsed / 60);
              return (
            <li key={d.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-b-2 bg-card">
              <Link href={appPath(d.appId, "deployments")} className="block flex-1 space-y-1.5 px-4 py-3 text-sm outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                <span className="block truncate font-semibold">{d.app}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusBadge {...deploymentStatus(d)} />
                  <span className="basis-full min-w-0 text-xs text-muted-foreground">{`${d.project} / ${d.environment}`}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(d.createdAt, data.now, language)}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground" title={d.message || undefined}>
                  {d.message || t("deployment.number", { id: d.id })}
                </span>
                <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
                  {d.commit && <code className="shrink-0 rounded border bg-muted/50 px-1.5 py-0.5 font-mono">{d.commit.slice(0, 7)}</code>}
                  <span>{elapsedText}</span>
                </span>
              </Link>
              <div className="flex flex-wrap gap-2 border-t px-3 py-2">
                <Link href={appPath(d.appId, "logs")} className={buttonVariants({ variant: "secondary", size: "sm", className: "h-8 px-2 text-xs" })}>
                  <DIconLogs className="size-3.5" />
                  {t("overview.openLogs")}
                </Link>
                {(d.status === "failed" || d.status === "cancelled" || d.status === "superseded") && (
                  <Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" disabled={busyApp !== null} onClick={() => void redeploy(d.appId)}>
                    <DIconRefreshCw className={`size-3.5 ${busyApp === d.appId ? "animate-spin" : ""}`} />
                    {t(busyApp === d.appId ? "overview.redeploying" : "overview.redeploy")}
                  </Button>
                )}
              </div>
            </li>
              );
            })()
          ))}
        </ol>
      )}
    </section>
  );
}
