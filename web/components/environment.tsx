"use client";

import { DIconPackage, DIconPackageOpen, DIconPlus, DIconSettings } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { AppDialog } from "@/components/app-dialog";
import { AppTable } from "@/components/app-table";
import { Breadcrumb } from "@/components/breadcrumb";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { api, appPath, environmentPath, type Environment } from "@/lib/api";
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
  if (!data || !project || !environment) return null;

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

  const shown = data.apps.filter((app) => matches(`${app.name} ${app.domain} ${app.repo}`, query));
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
      />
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
      {window?.name === "add" && <AppDialog environmentId={id} onClose={close} onSaved={added} />}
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
          onDelete={async () => {
            await api.deleteEnvironment(id);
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
  onDelete?: () => Promise<void>;
};

function EnvironmentDialog({ environment, onClose, onSubmit, onDelete }: EnvironmentDialogProps) {
  const t = useText();
  const [name, setName] = useState(environment?.name ?? "");
  return (
    <FormDialog
      icon={DIconPackage}
      title={t(environment ? "environment.settings" : "environment.new")}
      text={environment ? environment.name : t("environment.newText")}
      submitLabel={t(environment ? "action.save" : "action.create")}
      onClose={onClose}
      onSubmit={() => onSubmit(name)}
      deletion={onDelete && { label: t("environment.delete"), run: onDelete }}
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
