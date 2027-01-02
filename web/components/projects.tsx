"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconCloud, DIconFolder, DIconGrid, DIconPackageOpen, DIconPlus, DIconSort } from "@dokedu/icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { ProjectCards } from "@/components/project-cards";
import { ProjectDialog } from "@/components/project-dialog";
import { SearchInput } from "@/components/search-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { api, environmentPath, type Project } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { cn } from "@/lib/utils";

const orders = {
  name: { title: "projects.order.name", compare: (a: Project, b: Project, language: string) => a.name.localeCompare(b.name, language) },
  newest: { title: "projects.order.newest", compare: (a: Project, b: Project) => b.id - a.id },
  oldest: { title: "projects.order.oldest", compare: (a: Project, b: Project) => a.id - b.id },
} as const;
type Order = keyof typeof orders;

export function Projects() {
  const t = useText();
  const { language } = useLanguage();
  const router = useRouter();
  const attentionOnly = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("attention") === "1";
  const { data: projects, error, reload } = useLoaded(api.projects);
  const loadApps = useCallback(async () => {
    if (!attentionOnly || !projects) return [];
    return (await Promise.all(projects.flatMap((project) => project.environments.map((environment) => api.apps(environment.id))))).flat();
  }, [attentionOnly, projects]);
  const { data: apps } = useLoaded(loadApps);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>("name");
  const attentionProjects = new Set(
    apps?.filter((app) => app.live === "stopped" || app.latest === "failed")
      .map((app) => projects?.find((project) => project.environments.some((environment) => environment.id === app.environmentId))?.id)
      .filter((id): id is number => id !== undefined),
  );
  const shown = projects?.filter((p) => matches(`${p.name} ${p.description}`, query))
    .filter((p) => !attentionOnly || attentionProjects.has(p.id))
    .sort((a, b) => orders[order].compare(a, b, language));
  const totals = projects?.reduce((sum, project) => ({
    environments: sum.environments + project.environments.length,
    resources: sum.resources + project.resources,
  }), { environments: 0, resources: 0 });
  const create = (
    <Button size="lg" className="px-3" onClick={() => setCreating(true)}>
      <DIconPlus />
      {t("projects.new")}
    </Button>
  );

  return (
    <>
      <PageHeader title={attentionOnly ? t("overview.attentionCount") : t("menu.projects")} actions={create} />
      {error && <LoadError problem={error} onRetry={reload} />}
      {projects?.length === 0 && (
        <EmptyPage icon={DIconPackageOpen} title={t("projects.emptyTitle")} text={t("projects.emptyText")} action={create} />
      )}
      {shown && projects && projects.length > 0 && (
        <>
          <section aria-label={t("projects.summary")} className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3 xl:max-w-4xl">
            {[
              { label: t("projects.summary.projects"), value: projects.length, icon: DIconFolder },
              { label: t("projects.summary.environments"), value: totals!.environments, icon: DIconGrid },
              { label: t("projects.summary.resources"), value: totals!.resources, icon: DIconCloud },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className="group flex min-h-20 items-center gap-3 rounded-xl border bg-gradient-to-br from-card to-muted/40 px-4 py-3 transition-colors hover:border-primary/30">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-primary"><Icon className="size-4" /></span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-xl leading-tight font-semibold tabular-nums">{value}</p>
                </div>
              </div>
            ))}
          </section>
          <div className="mb-4 flex flex-wrap items-center gap-3 border-b pb-3">
            <SearchInput label={t("projects.search")} value={query} onChange={setQuery} />
            <span className="mr-auto text-sm text-muted-foreground">{shown.length} / {projects.length}</span>
            <Menu.Root>
              <Menu.Trigger aria-label={t("projects.sortedBy", { order: t(orders[order].title) })} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
                <DIconSort />
                {t("projects.sort")}
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={6} className="z-10 outline-none">
                  <Menu.Popup className={`min-w-44 ${menuPopup}`}>
                    <Menu.RadioGroup value={order} onValueChange={(value: Order) => setOrder(value)}>
                      {(Object.keys(orders) as Order[]).map((key) => (
                        <Menu.RadioItem key={key} value={key} closeOnClick className={menuRow}>
                          {t(orders[key].title)}
                          <Menu.RadioItemIndicator className="ml-auto text-primary">
                            <DIconCheck className="size-4" />
                          </Menu.RadioItemIndicator>
                        </Menu.RadioItem>
                      ))}
                    </Menu.RadioGroup>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
          {shown.length > 0 ? (
            <ProjectCards projects={shown} onChanged={reload} />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("projects.noMatch")}</p>
          )}
        </>
      )}
      {creating && (
        <ProjectDialog onClose={() => setCreating(false)} onCreated={(project) => router.push(environmentPath(project.environments[0].id))} />
      )}
    </>
  );
}
