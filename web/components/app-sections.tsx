"use client";

import { DIconArrowRight, DIconCheck, DIconCopy, DIconGlobe, DIconRocket, DIconShieldAlert } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { copyToClipboard } from "@/lib/clipboard";
import { AppForm } from "@/components/app-form";
import { AppFiles, AppTerminal, AppUsage } from "@/components/app-inspect";
import { AppBackups } from "@/components/app-backups";
import { AppReadiness } from "@/components/app-readiness";
import { AppTasks } from "@/components/app-tasks";
import { AppTags } from "@/components/app-tags";
import { Health, Limits, Storage } from "@/components/app-ops";
import { Deployments } from "@/components/deployments";
import { RecoveryPlan } from "@/components/recovery-plan";
import { Domain } from "@/components/domain";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { LogView } from "@/components/log-view";
import { PasswordInput } from "@/components/password-input";
import { Rollback } from "@/components/rollback";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Variables } from "@/components/variables";
import { Webhooks } from "@/components/webhooks";
import { api, appPath, environmentPath } from "@/lib/api";
import { appSections } from "@/lib/app-menu";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

const built: Record<string, () => React.ReactNode> = {
  "": General,
  domain: Domain,
  variables: Variables,
  source: Source,
  storage: Storage,
  health: Health,
  limits: Limits,
  deployments: AppDeployments,
  logs: Logs,
  terminal: AppTerminal,
  usage: AppUsage,
  files: AppFiles,
  webhooks: Webhooks,
  rollback: Rollback,
  backups: AppBackups,
  schedule: AppTasks,
  tags: AppTags,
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

const SOURCE_LABELS: Record<string, string> = {
  git: "Dockerfile / Auto",
  image: "Docker Image",
  compose: "Docker Compose",
  dockerfile: "Dockerfile",
};

function General() {
  const t = useText();
  const { app } = useApp();
  const methodValue = SOURCE_LABELS[app.sourceType ?? "git"] ?? SOURCE_LABELS.git;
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
          <Field name="method" label={t("general.method")} readOnly value={methodValue} />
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

function Source() {
  const t = useText();
  const { app } = useApp();
  const { data: keys } = useLoaded(api.sshKeys);
  const currentSSH = app.sshKeyId ?? 0;
  const [pickedSSH, setPickedSSH] = useState<number>();
  const sshKeyId = pickedSSH ?? currentSSH;

  if (app.sourceType === "image") {
    return (
      <SettingsCard title={t("section.source")}>
        <div>
          <AppForm
            fields={[
              { name: "image", label: t("resource.image"), placeholder: t("resource.imagePlaceholder"), required: true },
              { name: "command", label: t("resource.commandOptional"), placeholder: t("resource.commandPlaceholder"), hint: t("general.nextDeployment") },
            ]}
          />
        </div>
      </SettingsCard>
    );
  }

  if (app.sourceType === "compose") {
    return (
      <SettingsCard title={t("section.source")}>
        <div>
          <AppForm
            fields={[
              { name: "primaryService", label: t("resource.primaryService"), placeholder: t("resource.primaryServicePlaceholder") },
              { name: "composeYaml", label: t("resource.composeYaml"), multiline: 10, required: true, className: "font-mono text-xs", hint: t("general.nextDeployment") },
            ]}
          />
        </div>
      </SettingsCard>
    );
  }

  if (app.sourceType === "dockerfile") {
    return (
      <SettingsCard title={t("section.source")}>
        <div>
          <AppForm
            fields={[
              { name: "composeYaml", label: t("resource.dockerfile"), multiline: 10, required: true, className: "font-mono text-xs", hint: t("general.nextDeployment") },
            ]}
          />
        </div>
      </SettingsCard>
    );
  }

  const options: [string, string][] = [["0", t("ssh.none")]];
  for (const k of keys ?? []) {
    options.push([String(k.id), `${k.name} (${k.fingerprint})`]);
  }

  return (
    <SettingsCard title={t("section.source")}>
      <div>
        <AppForm
          fields={[
            { name: "repo", label: t("resource.repo"), placeholder: t("resource.repoExample"), inputMode: "url", required: true },
            { name: "branch", label: t("resource.branch"), placeholder: t("resource.branchDefault"), hint: t("general.nextDeployment") },
          ]}
          extra={sshKeyId !== currentSSH ? { sshKeyId } : undefined}
          extraDirty={sshKeyId !== currentSSH}
          onSaved={() => setPickedSSH(undefined)}
        >
          <div className="space-y-1.5 text-sm">
            <span className="font-medium">{t("ssh.keyForApp")}</span>
            <ChoiceMenu
              label={t("ssh.keyForApp")}
              className="flex h-10 w-full"
              value={String(sshKeyId)}
              options={options}
              onChange={(v) => setPickedSSH(Number(v))}
            />
            <p className="text-xs text-muted-foreground">{t("ssh.keyForAppHint")}</p>
          </div>
        </AppForm>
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
  const latest = deployments[0];
  const live = deployments.find(deployment => deployment.status === "live");
  return <div className="space-y-5"><AppReadiness />{latest?.status === "failed" && <RecoveryPlan failed={latest} live={live} />}{deployments.length === 0 ? <NotDeployed /> : <Deployments deployments={deployments} onCancel={(d) => void run(() => api.cancelDeployment(d.id))} />}</div>;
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
  const [confirming, setConfirming] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const [nameCopied, setNameCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  async function copyAppName() {
    try {
      if (!(await copyToClipboard(app.name))) throw new Error("copy failed");
      setNameCopied(true);
      setCopyError(false);
    } catch {
      setNameCopied(false);
      setCopyError(true);
    }
  }

  async function remove() {
    await api.deleteApp(app.id, password);
    router.replace(environmentPath(app.environmentId));
  }

  return (
    <>
      <SettingsCard title={t("resource.delete")}>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("danger.text")}</p>
          <div>
            <Button variant="destructive" size="lg" className="px-3" onClick={() => setConfirming(true)}>
              {t("resource.delete")}
            </Button>
          </div>
        </div>
      </SettingsCard>

      {confirming && (
        <FormDialog
          icon={DIconShieldAlert}
          title={t("resource.delete")}
          text={t("danger.confirm", { app: app.name })}
          submitLabel={t("action.confirmDelete")}
          submitVariant="destructive"
          submitDisabled={confirmName !== app.name || password === ""}
          onSubmit={remove}
          onClose={() => {
            setConfirming(false);
            setConfirmName("");
            setPassword("");
          }}
        >
          {(errors) => (
            <>
              <Field
                name="confirmName"
                label={t("danger.typeName", { app: app.name })}
                labelAction={<Button type="button" size="icon-sm" variant="ghost" title={t(nameCopied ? "danger.nameCopied" : "danger.copyName")} aria-label={t(nameCopied ? "danger.nameCopied" : "danger.copyName")} onClick={() => void copyAppName()}>{nameCopied ? <DIconCheck /> : <DIconCopy />}</Button>}
                placeholder={app.name}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
              />
              {copyError && <p role="status" className="text-xs text-muted-foreground">{t("danger.copyFailed")}</p>}
              <PasswordInput
                name="password"
                label={t("login.password")}
                autoComplete="current-password"
                required
                error={errors.password}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </>
          )}
        </FormDialog>
      )}
    </>
  );
}
