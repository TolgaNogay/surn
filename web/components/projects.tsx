"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconPackageOpen, DIconPlus, DIconSort } from "@dokedu/icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
  const { data: projects, error, reload } = useLoaded(api.projects);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>("name");
  const shown = projects?.filter((p) => matches(`${p.name} ${p.description}`, query)).sort((a, b) => orders[order].compare(a, b, language));
  const create = (
    <Button size="lg" className="px-3" onClick={() => setCreating(true)}>
      <DIconPlus />
      {t("projects.new")}
    </Button>
  );

  return (
    <>
      <PageHeader title={t("menu.projects")} actions={create} />
      {error && <LoadError problem={error} onRetry={reload} />}
      {projects?.length === 0 && (
        <EmptyPage icon={DIconPackageOpen} title={t("projects.emptyTitle")} text={t("projects.emptyText")} action={create} />
      )}
      {shown && projects!.length > 0 && (
        <>
          <div className="mb-4 flex items-center justify-between gap-3">
            <SearchInput label={t("projects.search")} value={query} onChange={setQuery} />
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
