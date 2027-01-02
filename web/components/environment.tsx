"use client";

import { DIconPackage, DIconPackageOpen, DIconPlus, DIconSettings, DIconShieldAlert } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppTable } from "@/components/app-table";
import { Breadcrumb } from "@/components/breadcrumb";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { PasswordInput } from "@/components/password-input";
import { ResourceChooser } from "@/components/resource-chooser";
import { SearchInput } from "@/components/search-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, appPath, environmentPath, projectSettingsPath, type Environment } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { isBusy } from "@/lib/status";

/** One environment of a project, chosen by ?env= because a static export has no pages for ids. */
export function EnvironmentPage() {
  const params = useSearchParams();
  const id = Number(params.get("env"));
  return <EnvironmentView key={id} id={id} startAdding={params.get("new") === "1"} />;
}

type Window = { name: "add" } | { name: "rename" } | { name: "new-environment" } | null;

function EnvironmentView({ id, startAdding }: { id: number; startAdding: boolean }) {
  const t = useText();
  const router = useRouter();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [projects, apps] = await Promise.all([api.projects(), api.apps(id)]);
      return { projects, apps };
    }, [id]),
    ({ apps }) => (apps.some((app) => isBusy(app.latest)) ? 3000 : 0),
  );
  const [window, setWindow] = useState<Window>(startAdding ? { name: "add" } : null);
  const [query, setQuery] = useState("");
  const project = data?.projects.find((p) => p.environments.some((e) => e.id === id));
  const environment = project?.environments.find((e) => e.id === id);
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

  function close() {
    setWindow(null);
    if (startAdding) router.replace(environmentPath(id)); // a reload must not open the form again
  }
  function saved() {
    close();
    reload();
  }

  function added(appId: number) {
    // Going back from there must not open the form again.
    if (startAdding) router.replace(appPath(appId, "deployments"));
    else router.push(appPath(appId, "deployments"));
  }

  const shown = data.apps.filter((app) => matches(`${app.name} ${app.domain} ${app.repo} ${app.image ?? ""} ${app.templateId ?? ""}`, query));
  const add = (
    <Button size="lg" className="px-3" onClick={() => setWindow({ name: "add" })}>
      <DIconPlus />
      {t("resource.new")}
    </Button>
  );
  return (
    <>
      <Breadcrumb
        projects={data.projects}
        project={project}
        environment={environment}
        onAddEnvironment={() => setWindow({ name: "new-environment" })}
        actions={
          <Link href={projectSettingsPath(project.id)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <DIconSettings className="size-4" />
            {t("projects.settings")}
          </Link>
        }
      />
      {window?.name === "add" ? (
        <ResourceChooser environmentId={id} onBack={close} onSaved={added} />
      ) : (
        <>
          <PageHeader
            title={environment.name}
            beside={
              <Button variant="ghost" size="icon" aria-label={t("environment.settings")} title={t("environment.settings")} onClick={() => setWindow({ name: "rename" })}>
                <DIconSettings />
              </Button>
            }
            below={t("environment.resources", { project: project.name, count: data.apps.length })}
            actions={add}
          />
          {data.apps.length === 0 ? (
            <EmptyPage icon={DIconPackageOpen} title={t("environment.emptyTitle")} text={t("environment.emptyText")} action={add} />
          ) : (
            <div className="space-y-4">
              <SearchInput label={t("environment.search")} value={query} onChange={setQuery} />
              {shown.length > 0 ? (
                <AppTable apps={shown} />
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">{t("environment.noMatch")}</p>
              )}
            </div>
          )}
        </>
      )}
      {window?.name === "new-environment" && (
        <EnvironmentDialog
          onClose={close}
          onSubmit={async (name) => router.push(environmentPath((await api.createEnvironment(project.id, name)).id))}
        />
      )}
      {window?.name === "rename" && (
        <EnvironmentDialog
          environment={environment}
          onClose={close}
          onSubmit={async (name) => {
            await api.renameEnvironment(id, name);
            saved();
          }}
          onDelete={async (password) => {
            await api.deleteEnvironment(id, password);
            router.replace(environmentPath(project.environments.find((e) => e.id !== id)!.id)); // the last one cannot be deleted
          }}
        />
      )}
    </>
  );
}

type EnvironmentDialogProps = {
  environment?: Environment;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
  onDelete?: (password: string) => Promise<void>;
};

function EnvironmentDialog({ environment, onClose, onSubmit, onDelete }: EnvironmentDialogProps) {
  const t = useText();
  const [name, setName] = useState(environment?.name ?? "");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  if (environment && confirmingDelete && onDelete) {
    return (
      <FormDialog
        key="delete"
        icon={DIconShieldAlert}
        title={t("environment.delete")}
        text={t("environment.deleteConfirm", { name: environment.name })}
        submitLabel={t("action.confirmDelete")}
        submitVariant="destructive"
        submitDisabled={confirmName !== environment.name || confirmPassword === ""}
        onClose={onClose}
        onSubmit={() => onDelete(confirmPassword)}
        footerAction={
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="mr-auto px-3"
            onClick={() => {
              setConfirmingDelete(false);
              setConfirmName("");
              setConfirmPassword("");
            }}
          >
            {t("action.back")}
          </Button>
        }
      >
        {(errors) => (
          <>
            <Field
              name="confirmName"
              label={t("environment.deleteTypeName", { name: environment.name })}
              placeholder={environment.name}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
            <PasswordInput
              name="password"
              label={t("login.password")}
              autoComplete="current-password"
              required
              error={errors.password}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </>
        )}
      </FormDialog>
    );
  }

  return (
    <FormDialog
      key="edit"
      icon={DIconPackage}
      title={t(environment ? "environment.settings" : "environment.new")}
      text={environment ? environment.name : t("environment.newText")}
      submitLabel={t(environment ? "action.save" : "action.create")}
      onClose={onClose}
      onSubmit={() => onSubmit(name)}
      footerAction={
        onDelete && (
          <Button type="button" variant="destructive" size="lg" className="mr-auto px-3" onClick={() => setConfirmingDelete(true)}>
            {t("environment.delete")}
          </Button>
        )
      }
    >
      {(errors) => (
        <Field
          name="name"
          label={t("environment.name")}
          placeholder="staging"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          error={errors.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
    </FormDialog>
  );
}
