"use client";

import { DIconExternalLink, DIconPlay, DIconRefreshCw, DIconRocket, DIconSquareStop } from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { Breadcrumb } from "@/components/breadcrumb";
import { DeployPreflight } from "@/components/deploy-preflight";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, appPath, toApiError, type ApiError, type App, type Deployment } from "@/lib/api";
import { appSections, appSlug } from "@/lib/app-menu";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { isBusy } from "@/lib/status";
import { cn } from "@/lib/utils";

type OpenApp = {
  app: App;
  deployments: Deployment[];
  reload: () => Promise<void>;
  /** Does something with the app, shows what went wrong above the page, and reloads. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  busy: boolean;
  markNeedsRestart: (needed: boolean) => void;
};

const AppContext = createContext<OpenApp | null>(null);

/** The app that the page is about. Only below AppFrame. */
export const useApp = () => use(AppContext)!;

/** What all pages of an app share. It is chosen by ?id= because a static export has no pages for ids. */
export function AppFrame({ children }: { children: ReactNode }) {
  const id = Number(useSearchParams().get("id"));
  return (
    <Frame key={id} id={id}>
      {children}
    </Frame>
  );
}

function Frame({ id, children }: { id: number; children: ReactNode }) {
  const t = useText();
  const router = useRouter();
  const slug = appSlug(usePathname()) ?? "";
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [projects, app, deployments] = await Promise.all([api.projects(), api.app(id), api.deployments(id)]);
      return { projects, app, deployments, siblings: await api.apps(app.environmentId) };
    }, [id]),
    ({ app }) => (isBusy(app.latest) ? 1500 : 0),
  );
  const [busy, setBusy] = useState(false);
  const [preflight, setPreflight] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [needsRestart, setNeedsRestart] = useState(false);
  const restartKey = `surn.app.${id}.needsRestart`;

  const project = data?.projects.find((p) => p.environments.some((e) => e.id === data.app.environmentId));
  const environment = project?.environments.find((e) => e.id === data?.app.environmentId);
  const missing = (error && !data && error.code === "not_found") || (!!data && (!project || !environment));

  useEffect(() => {
    if (missing) router.replace("/");
  }, [missing, router]);

  if (missing) return null;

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
  if (!data || !project || !environment) return <PageSkeleton rows={3} />;
  const { app } = data;

  async function run(action: () => Promise<unknown>) {
    setFailure(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setFailure(toApiError(e));
    }
    await reload();
    setBusy(false);
  }
  async function deploy() {
    await api.deploy(id);
    window.dispatchEvent(new Event("surn:deployment-changed"));
    markNeedsRestart(false);
    if (slug !== "deployments") router.push(appPath(id, "deployments"));
  }
  function markNeedsRestart(needed: boolean) {
    setNeedsRestart(needed);
    if (needed) window.localStorage.setItem(restartKey, "1");
    else window.localStorage.removeItem(restartKey);
  }
  async function restart() {
    await api.stopApp(id);
    await api.startApp(id);
    markNeedsRestart(false);
  }

  return (
    <AppContext value={{ app, deployments: data.deployments, reload, run, busy, markNeedsRestart }}>
      <Breadcrumb
        projects={data.projects}
        project={project}
        environment={environment}
        app={app}
        apps={data.siblings}
        slug={slug}
        actions={
          <>
            {app.live === "running" && app.url && (
              <a
                href={app.url}
                target="_blank"
                rel="noreferrer"
                aria-label={t("app.open")}
                title={t("app.open")}
                className={cn(buttonVariants({ variant: "outline" }), "max-w-60 min-w-0")}
              >
                <DIconExternalLink />
                <span className="truncate">{app.domain || app.url}</span>
              </a>
            )}
            {app.live === "running" && (
              <Button variant="outline" disabled={busy} onClick={() => void run(() => api.stopApp(id))}>
                <DIconSquareStop />
                {t("app.stop")}
              </Button>
            )}
            {app.live === "stopped" && (
              <Button variant="outline" disabled={busy} onClick={() => void run(() => api.startApp(id))}>
                <DIconPlay />
                {t("app.start")}
              </Button>
            )}
            {app.live === "running" && (
              <Button variant="outline" disabled={busy} onClick={() => void run(restart)}>
                <DIconRefreshCw className={busy ? "motion-safe:animate-spin" : ""} />
                {t("app.restart")}
              </Button>
            )}
            <Button disabled={busy} onClick={() => setPreflight(true)}>
              <DIconRocket />
              {t("app.deploy")}
            </Button>
          </>
        }
      />
      <PageHeader title={t(appSections.find((section) => section.slug === slug)!.title)} />
      <div className="flex w-full flex-1 flex-col gap-6">
        <FormError problem={failure} />
        {needsRestart && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            <p className="font-medium">{t("app.restartNeeded")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy || app.live !== "running"} onClick={() => void run(restart)}>
                <DIconRefreshCw className={busy ? "motion-safe:animate-spin" : ""} />
                {t("app.restart")}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => setPreflight(true)}>
                <DIconRocket />
                {t("app.deploy")}
              </Button>
            </div>
          </div>
        )}
        {children}
      </div>
      {preflight && <DeployPreflight app={app} onClose={() => setPreflight(false)} onDeploy={async () => { await run(deploy); setPreflight(false); }} />}
    </AppContext>
  );
}
