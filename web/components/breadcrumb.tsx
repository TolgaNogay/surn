"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconChevronUpDown, DIconPlus } from "@dokedu/icons/react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { environmentPath, type Environment, type Project } from "@/lib/api";
import { useText } from "@/lib/language";
import { cn } from "@/lib/utils";

type Props = {
  projects: Project[];
  project: Project;
  environment: Environment;
  onAddEnvironment?: () => void;
  /** The page inside of the environment, if it is one. */
  page?: string;
};

/** Where a page is, with menus to go elsewhere. */
export function Breadcrumb({ projects, project, environment, onAddEnvironment, page }: Props) {
  const t = useText();
  const slash = <span className="text-muted-foreground">{"/"}</span>;
  return (
    <nav aria-label={t("environment.location")} className="-mx-6 -mt-6 mb-6 flex flex-wrap items-center gap-1 border-b px-4 py-2.5 text-sm md:-mx-10 md:-mt-10 md:mb-8 md:px-8">
      <Link href="/projects" className={buttonVariants({ variant: "ghost" })}>
        {t("menu.projects")}
      </Link>
      {slash}
      <Switcher
        label={t("environment.project", { name: project.name })}
        current={project.name}
        items={projects.map((p) => ({ key: p.id, title: p.name, href: environmentPath(p.environments[0].id), current: p === project }))}
      />
      {slash}
      {page ? (
        <>
          <Link href={environmentPath(environment.id)} className={cn(buttonVariants({ variant: "ghost" }), "max-w-60 min-w-0 shrink")}>
            <span className="truncate">{environment.name}</span>
          </Link>
          {slash}
          <span aria-current="page" className="max-w-60 truncate px-2.5 font-medium">
            {page}
          </span>
        </>
      ) : (
        <Switcher
          label={t("environment.current", { name: environment.name })}
          current={environment.name}
          items={project.environments.map((e) => ({ key: e.id, title: e.name, href: environmentPath(e.id), current: e === environment }))}
          onAdd={onAddEnvironment}
        />
      )}
    </nav>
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
