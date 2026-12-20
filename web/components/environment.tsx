"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconChevronUpDown, DIconPackage, DIconPackageOpen, DIconPlus, DIconSettings } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { AppDialog } from "@/components/app-dialog";
import { AppTable } from "@/components/app-table";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { SearchInput } from "@/components/search-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { api, environmentPath, type App, type Environment, type Project } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { cn } from "@/lib/utils";

/** One environment of a project, chosen by ?env= because a static export has no pages for ids. */
export function EnvironmentPage() {
  const params = useSearchParams();
  const id = Number(params.get("env"));
  return <EnvironmentView key={id} id={id} startAdding={params.get("new") === "1"} />;
}

type Window = { name: "add" } | { name: "app"; app: App } | { name: "rename" } | { name: "new-environment" } | null;

function EnvironmentView({ id, startAdding }: { id: number; startAdding: boolean }) {
  const t = useText();
  const router = useRouter();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [projects, apps] = await Promise.all([api.projects(), api.apps(id)]);
      return { projects, apps };
    }, [id]),
  );
  const [window, setWindow] = useState<Window>(startAdding ? { name: "add" } : null);
  const [query, setQuery] = useState("");
  const project = data?.projects.find((p) => p.environments.some((e) => e.id === id));
  const environment = project?.environments.find((e) => e.id === id);

  if (error) {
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

  const shown = data.apps.filter((app) => matches(`${app.name} ${app.domain} ${app.repo}`, query));
  const add = (
    <Button size="lg" className="px-3" onClick={() => setWindow({ name: "add" })}>
      <DIconPlus />
      {t("resource.new")}
    </Button>
  );
  return (
    <>
      <nav aria-label={t("environment.location")} className="-mx-6 -mt-6 mb-6 flex flex-wrap items-center gap-1 border-b px-4 py-2.5 text-sm md:-mx-10 md:-mt-10 md:mb-8 md:px-8">
        <Link href="/projects" className={buttonVariants({ variant: "ghost" })}>
          {t("menu.projects")}
        </Link>
        <span className="text-muted-foreground">{"/"}</span>
        <Switcher
          label={t("environment.project", { name: project.name })}
          current={project.name}
          items={data.projects.map((p: Project) => ({ key: p.id, title: p.name, href: environmentPath(p.environments[0].id), current: p === project }))}
        />
        <span className="text-muted-foreground">{"/"}</span>
        <Switcher
          label={t("environment.current", { name: environment.name })}
          current={environment.name}
          items={project.environments.map((e) => ({ key: e.id, title: e.name, href: environmentPath(e.id), current: e === environment }))}
          onAdd={() => setWindow({ name: "new-environment" })}
        />
      </nav>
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
            <AppTable apps={shown} onOpen={(app) => setWindow({ name: "app", app })} />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("environment.noMatch")}</p>
          )}
        </div>
      )}
      {window?.name === "add" && <AppDialog environmentId={id} onClose={close} onSaved={saved} />}
      {window?.name === "app" && <AppDialog environmentId={id} app={window.app} onClose={close} onSaved={saved} />}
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

type SwitcherProps = {
  label: string;
  current: string;
  items: { key: number; title: string; href: string; current: boolean }[];
  onAdd?: () => void;
};

function Switcher({ label, current, items, onAdd }: SwitcherProps) {
  const t = useText();
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={label} className={cn(buttonVariants({ variant: "ghost" }), "max-w-60 min-w-0 shrink")}>
        <span className="truncate">{current}</span>
        <DIconChevronUpDown className="text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={6} className="z-10 outline-none">
          <Menu.Popup className={`max-h-80 max-w-72 min-w-48 overflow-y-auto ${menuPopup}`}>
            {items.map((item) => (
              <Menu.LinkItem key={item.key} closeOnClick render={<Link href={item.href} />} className={menuRow}>
                <span className="truncate">{item.title}</span>
                {item.current && <DIconCheck className="ml-auto size-4 shrink-0 text-primary" />}
              </Menu.LinkItem>
            ))}
            {onAdd && (
              <>
                <Menu.Separator className="my-1.5 h-px bg-border" />
                <Menu.Item onClick={onAdd} className={menuRow}>
                  <DIconPlus className="size-4" />
                  {t("environment.new")}
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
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
