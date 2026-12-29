"use client";

import { DIconActivity, DIconBox, DIconFolderGit, DIconPackageOpen, DIconPlus, DIconServer, DIconShieldAlert } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { ProjectDialog } from "@/components/project-dialog";
import { ProjectTable } from "@/components/project-table";
import { StatusBadge } from "@/components/status-badge";
import { Table } from "@/components/table";
import { TwoFactorReminder } from "@/components/two-factor-reminder";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, appPath, environmentPath } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { deploymentStatus, isBusy } from "@/lib/status";
import { timeAgo } from "@/lib/time";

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
  return (
    <div className="flex flex-1 flex-col gap-4">
      <TwoFactorReminder />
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
          <OverviewStatus projects={projects.length} resources={projects.reduce((total, project) => total + project.resources, 0)} running={apps?.filter((app) => app.live === "running").length} attention={apps?.filter((app) => app.live === "stopped" || app.latest === "failed").length} />
          <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="min-w-0 space-y-8">
              <section className="space-y-3">
                <div className="flex h-8 items-center gap-1">
                  <h2 className="font-semibold">{t("menu.projects")}</h2>
                  <Button variant="ghost" size="icon" aria-label={t("projects.new")} title={t("projects.new")} onClick={() => setCreating(true)}>
                    <DIconPlus />
                  </Button>
                </div>
                <ProjectTable projects={projects} onChanged={reload} />
              </section>
              <Servers />
            </div>
            <aside className="min-w-0 space-y-8 xl:pt-11">
              <HostResources />
              <RecentDeployments />
            </aside>
          </div>
        </div>
      )}
      {creating && (
        <ProjectDialog onClose={() => setCreating(false)} onCreated={(project) => router.push(environmentPath(project.environments[0].id))} />
      )}
    </div>
  );
}

function HostResources() {
  const t = useText();
  const load = useCallback(() => api.resources(900), []);
  const { data } = useLoaded(load, () => 15_000);
  const values = data?.current;
  const metrics = [
    { label: "CPU", value: values?.CPU },
    { label: "RAM", value: values?.RAM },
    { label: t("monitor.disk"), value: values?.Disk },
  ];
  return (
    <section className="rounded-xl border bg-card px-5 py-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-semibold">{t("overview.hostResources")}</h2>
        <Link href="/monitoring/resources" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{t("menu.monitoring")}</Link>
      </div>
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
        {metrics.map(({ label, value }) => {
          const percent = value !== undefined && value >= 0 ? Math.min(100, value) : null;
          return (
            <div key={label} className="space-y-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-medium tabular-nums">{percent === null ? "—" : `${percent.toFixed(0)}%`}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
                <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent ?? 0}%` }} />
              </div>
            </div>
          );
        })}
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
    { label: t("overview.attentionCount"), value: attention ?? "—", icon: DIconShieldAlert, href: "/monitoring/logs", tone: "text-amber-700 bg-amber-500/10 dark:text-amber-300", hint: t("overview.attentionHint") },
  ];
  return (
    <section aria-label={t("overview.systemStatus")} className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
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

/** Only the server that the panel runs on, for now. */
function Servers() {
  const t = useText();
  // Asks Docker, which can take a moment. The rest of the page does not wait for it.
  const { data: server } = useLoaded(api.server);
  return (
    <section className="space-y-3">
      <h2 className="flex h-8 items-center font-semibold">{t("menu.servers")}</h2>
      <Table headings={[t("resource.server"), t("overview.description"), t("resource.status")]}>
        <tr>
          <td className="px-4 py-3 font-semibold">
            <span className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
                <DIconServer className="size-4" />
              </span>
              localhost
            </span>
          </td>
          <td className="px-4 py-3 text-muted-foreground">{t("overview.serverText")}</td>
          <td className="w-40 px-4 py-3">
            {server && <StatusBadge text={server.docker ? "overview.serverReady" : "status.unknown"} tone={server.docker ? "good" : "bad"} />}
          </td>
        </tr>
      </Table>
    </section>
  );
}

const loadRecent = async () => ({ list: await api.recentDeployments(), now: Date.now() / 1000 });

function RecentDeployments() {
  const t = useText();
  const { language } = useLanguage();
  const { data } = useLoaded(loadRecent, ({ list }) => (list.some((d) => isBusy(d.status)) ? 3000 : 60_000));
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="flex h-8 items-center font-semibold">{t("overview.recent")}</h2>
      {data?.list.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t("overview.noRecent")}</p>}
      {data && data.list.length > 0 && (
        <ol className="grid gap-3">
          {data.list.map((d) => (
            <li key={d.id} className="overflow-hidden rounded-xl border border-b-2 bg-card">
              <Link
                href={appPath(d.appId, "deployments")}
                className="block space-y-1.5 px-4 py-3 text-sm outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="block truncate font-semibold">{d.app}</span>
                <span className="flex items-center gap-3">
                  <StatusBadge {...deploymentStatus(d)} />
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{`${d.project} / ${d.environment}`}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(d.createdAt, data.now, language)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
