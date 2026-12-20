"use client";

import { DIconArrowRight, DIconGlobe, DIconRocket } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore } from "react";
import { useApp } from "@/components/app";
import { AppForm } from "@/components/app-form";
import { FormError } from "@/components/auth-shell";
import { Deployments } from "@/components/deployments";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { LogView } from "@/components/log-view";
import { RichText } from "@/components/rich-text";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Variables } from "@/components/variables";
import { api, appPath, environmentPath, toApiError, type ApiError } from "@/lib/api";
import { appSections } from "@/lib/app-menu";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

const built: Record<string, () => React.ReactNode> = {
  "": General,
  domain: Domain,
  variables: Variables,
  source: Source,
  deployments: AppDeployments,
  logs: Logs,
  danger: Danger,
};

/** The page of an app that belongs to an entry of its menu. */
export function AppSection({ slug }: { slug: string }) {
  const t = useText();
  const Built = built[slug];
  if (Built) return <Built />;
  const { icon, soon } = appSections.find((section) => section.slug === slug)!;
  return <EmptyPage icon={icon} title={t("soon.title")} text={t(soon!)} />;
}

function General() {
  const t = useText();
  const { app } = useApp();
  return (
    <>
      <SettingsCard title={t("general.details")}>
        <div>
          <AppForm
            fields={[
              { name: "name", label: t("resource.name"), required: true },
              { name: "description", label: t("projects.description"), autoCapitalize: "sentences", spellCheck: true },
            ]}
          />
        </div>
      </SettingsCard>
      <SettingsCard title={t("general.access")}>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{t("general.public")}</h3>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <DIconGlobe className="size-4" />
            </span>
            <p className="min-w-40 flex-1 text-sm font-medium break-all">{app.url || <span className="font-normal text-muted-foreground">{t("app.noDomain")}</span>}</p>
            <Link href={appPath(app.id, "domain")} className={cn(buttonVariants({ variant: "outline" }))}>
              {t(app.domain ? "general.manageDomain" : "app.addDomain")}
              <DIconArrowRight />
            </Link>
          </div>
        </div>
        <div>
          <Field name="internal" label={t("general.internal")} hint={t("general.internalText")} readOnly value={`http://${app.internal}:${app.port}`} className="font-mono text-sm" />
        </div>
      </SettingsCard>
      <SettingsCard title={t("general.run")}>
        <div>
          <Field name="method" label={t("general.method")} readOnly value="Dockerfile" />
        </div>
        <div>
          <AppForm
            fields={[{ name: "port", label: t("resource.port"), inputMode: "numeric", required: true, hint: `${t("general.portText")} ${t("general.nextDeployment")}` }]}
          />
        </div>
      </SettingsCard>
    </>
  );
}

const never = () => () => {};

function Domain() {
  const t = useText();
  const { app } = useApp();
  const local = useSyncExternalStore(never, () => window.location.hostname === "localhost", () => false);
  return (
    <SettingsCard title={t("section.domain")}>
      <div>
        <AppForm fields={[{ name: "domain", label: t("resource.domainOptional"), placeholder: t("resource.domainExample"), inputMode: "url" }]}>
          <p className="text-sm text-muted-foreground">
            {t("domain.text")} {local && <RichText text={t("app.localDomain", { name: app.name })} />}
          </p>
        </AppForm>
      </div>
    </SettingsCard>
  );
}

function Source() {
  const t = useText();
  return (
    <SettingsCard title={t("section.source")}>
      <div>
        <AppForm
          fields={[
            { name: "repo", label: t("resource.repo"), placeholder: t("resource.repoExample"), inputMode: "url", required: true },
            { name: "branch", label: t("resource.branch"), placeholder: t("resource.branchDefault"), hint: t("general.nextDeployment") },
          ]}
        />
      </div>
    </SettingsCard>
  );
}

function NotDeployed() {
  const t = useText();
  return <EmptyPage icon={DIconRocket} title={t("app.emptyTitle")} text={t("app.emptyText")} />;
}

function AppDeployments() {
  const { deployments, run } = useApp();
  if (deployments.length === 0) return <NotDeployed />;
  return <Deployments deployments={deployments} onCancel={(d) => void run(() => api.cancelDeployment(d.id))} />;
}

/** What the running version prints. */
function Logs() {
  const { app } = useApp();
  return app.live === "none" ? <NotDeployed /> : <Output id={app.id} />;
}

function Output({ id }: { id: number }) {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.appLog(id), [id]), () => 3000);
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  return data ? <LogView label={t("menu.logs")} text={data.log} empty={t("app.noOutput")} /> : null;
}

function Danger() {
  const t = useText();
  const router = useRouter();
  const { app } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function remove() {
    if (!asking) return setAsking(true);
    setBusy(true);
    try {
      await api.deleteApp(app.id);
      router.replace(environmentPath(app.environmentId));
    } catch (e) {
      setError(toApiError(e));
      setAsking(false);
      setBusy(false);
    }
  }
  return (
    <SettingsCard title={t("resource.delete")}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("danger.text")}</p>
        <FormError problem={error} />
        <div className="flex gap-2">
          <Button variant="destructive" size="lg" className="px-3" disabled={busy} onClick={remove}>
            {t(asking ? "action.confirmDelete" : "resource.delete")}
          </Button>
          {asking && !busy && (
            <Button variant="outline" size="lg" className="px-3" onClick={() => setAsking(false)}>
              {t("action.cancel")}
            </Button>
          )}
        </div>
      </div>
    </SettingsCard>
  );
}
