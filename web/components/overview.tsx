"use client";

import { DIconPackageOpen, DIconPlus, DIconServer } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
        <div className="mt-2 grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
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
          <RecentDeployments />
        </div>
      )}
      {creating && (
        <ProjectDialog onClose={() => setCreating(false)} onCreated={(project) => router.push(environmentPath(project.environments[0].id))} />
      )}
    </div>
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
        <ol className="divide-y overflow-hidden rounded-xl border border-b-2 bg-card">
          {data.list.map((d) => (
            <li key={d.id}>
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
