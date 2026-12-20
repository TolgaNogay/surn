"use client";

import { Tabs } from "@base-ui/react/tabs";
import { DIconExternalLink, DIconGlobe, DIconPlay, DIconRocket, DIconSettings, DIconSquareStop } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState, useSyncExternalStore } from "react";
import { AppDialog } from "@/components/app-dialog";
import { FormError } from "@/components/auth-shell";
import { Breadcrumb } from "@/components/breadcrumb";
import { Deployments } from "@/components/deployments";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { LogView } from "@/components/log-view";
import { PageHeader } from "@/components/page-header";
import { RichText } from "@/components/rich-text";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, environmentPath, toApiError, type ApiError, type App } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { appStatus, isBusy } from "@/lib/status";
import { cn } from "@/lib/utils";

/** One app, chosen by ?id= because a static export has no pages for ids. */
export function AppPage() {
  const id = Number(useSearchParams().get("id"));
  return <AppView key={id} id={id} />;
}

function AppView({ id }: { id: number }) {
  const t = useText();
  const router = useRouter();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [projects, app, deployments] = await Promise.all([api.projects(), api.app(id), api.deployments(id)]);
      return { projects, app, deployments };
    }, [id]),
    ({ app }) => (isBusy(app.latest) ? 1500 : 0),
  );
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) {
    return (
      <>
        <LoadError problem={error} onRetry={reload} />
        <Link href="/projects" className="mt-4 text-sm font-medium text-primary hover:underline">
          {t("environment.back")}
        </Link>
      </>
    );
  }
  const project = data?.projects.find((p) => p.environments.some((e) => e.id === data.app.environmentId));
  const environment = project?.environments.find((e) => e.id === data?.app.environmentId);
  if (!data || !project || !environment) return null;
  const { app, deployments } = data;

  async function run(action: () => Promise<unknown>) {
    setFailure(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setFailure(toApiError(e));
    }
    setBusy(false);
    reload();
  }

  const deploy = (
    <Button size="lg" className="px-3" disabled={busy} onClick={() => void run(() => api.deploy(id))}>
      <DIconRocket />
      {t("app.deploy")}
    </Button>
  );
  return (
    <>
      <Breadcrumb projects={data.projects} project={project} environment={environment} page={app.name} />
      <PageHeader
        title={app.name}
        beside={
          <Button variant="ghost" size="icon" aria-label={t("resource.settings")} title={t("resource.settings")} onClick={() => setSettings(true)}>
            <DIconSettings />
          </Button>
        }
        below={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge {...appStatus(app)} />
            <a href={app.repo} target="_blank" rel="noreferrer" className="break-all hover:text-foreground hover:underline">
              {app.repo.replace("https://", "")}
            </a>
            {app.branch && <span>{app.branch}</span>}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {app.live === "running" && app.url && (
              <a href={app.url} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "px-3")}>
                <DIconExternalLink />
                {t("app.open")}
              </a>
            )}
            {app.live === "running" && (
              <Button variant="outline" size="lg" className="px-3" disabled={busy} onClick={() => void run(() => api.stopApp(id))}>
                <DIconSquareStop />
                {t("app.stop")}
              </Button>
            )}
            {app.live === "stopped" && (
              <Button variant="outline" size="lg" className="px-3" disabled={busy} onClick={() => void run(() => api.startApp(id))}>
                <DIconPlay />
                {t("app.start")}
              </Button>
            )}
            {deploy}
          </div>
        }
      />
      <div className="flex flex-1 flex-col gap-4">
        <FormError problem={failure} />
        {!app.domain && <NoDomain app={app} onAdd={() => setSettings(true)} />}
        {deployments.length === 0 ? (
          <EmptyPage icon={DIconRocket} title={t("app.emptyTitle")} text={t("app.emptyText")} action={deploy} />
        ) : (
          <Tabs.Root defaultValue="deployments" className="space-y-4">
            <Tabs.List className="flex gap-1 border-b text-sm">
              {([["deployments", "app.deployments"], ["output", "app.output"]] as const).map(([value, title]) => (
                <Tabs.Tab
                  key={value}
                  value={value}
                  className="-mb-px border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-active:border-primary data-active:text-foreground"
                >
                  {t(title)}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            <Tabs.Panel value="deployments">
              <Deployments deployments={deployments} onCancel={(d) => void run(() => api.cancelDeployment(d.id))} />
            </Tabs.Panel>
            <Tabs.Panel value="output">
              <Output id={id} />
            </Tabs.Panel>
          </Tabs.Root>
        )}
      </div>
      {settings && (
        <AppDialog
          environmentId={environment.id}
          app={app}
          onClose={() => setSettings(false)}
          onSaved={() => {
            setSettings(false);
            reload();
          }}
          onDeleted={() => router.replace(environmentPath(environment.id))}
        />
      )}
    </>
  );
}

const never = () => () => {};

function NoDomain({ app, onAdd }: { app: App; onAdd: () => void }) {
  const t = useText();
  const local = useSyncExternalStore(never, () => window.location.hostname === "localhost", () => false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
      <p className="flex items-start gap-2.5 text-muted-foreground">
        <DIconGlobe className="mt-0.5 size-4 shrink-0" />
        <span>
          {t("app.noDomain")} {local && <RichText text={t("app.localDomain", { name: app.name })} />}
        </span>
      </p>
      <Button variant="secondary" onClick={onAdd}>
        {t("app.addDomain")}
      </Button>
    </div>
  );
}

/** What the running version prints. */
function Output({ id }: { id: number }) {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.appLog(id), [id]), () => 3000);
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  return data ? <LogView label={t("app.output")} text={data.log} empty={t("app.noOutput")} /> : null;
}
