"use client";

import { DIconGrid, DIconPlus, DIconSettings } from "@dokedu/icons/react";
import Link from "next/link";
import { useState } from "react";
import { ProjectDialog } from "@/components/project-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { environmentPath, projectIconPath, type Project } from "@/lib/api";
import { useText } from "@/lib/language";

export function ProjectCards({ projects, onChanged }: { projects: Project[]; onChanged: () => void }) {
  const t = useText();
  const [editing, setEditing] = useState<Project | null>(null);
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => {
          const path = environmentPath(project.environments[0].id);
          return (
            <li key={project.id} className="relative flex flex-col rounded-xl border border-b-2 bg-card px-4 transition-colors hover:border-foreground/25">
              <div className="flex flex-1 items-center gap-3 py-4">
                <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border text-muted-foreground">
                  {project.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={projectIconPath(project)} alt={project.name} className="size-full object-cover" />
                  ) : (
                    <DIconGrid className="size-4" />
                  )}
                </span>
                <div className="min-w-0">
                  {/* The link covers the whole card, below the two buttons. */}
                  <Link href={path} className="block truncate text-base font-semibold outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                    {project.name}
                  </Link>
                  {project.description && <p className="truncate text-sm text-muted-foreground">{project.description}</p>}
                </div>
              </div>
              <div className="flex items-center border-t py-2 text-sm text-muted-foreground">
                <p className="flex-1">
                  {t("projects.environments", { count: project.environments.length })} {"·"} {t("projects.resources", { count: project.resources })}
                </p>
                <Link
                  href={`${path}&new=1`}
                  aria-label={t("projects.addTo", { project: project.name })}
                  title={t("resource.new")}
                  className={buttonVariants({ variant: "ghost", size: "icon", className: "relative" })}
                >
                  <DIconPlus />
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative"
                  aria-label={t("projects.settingsOf", { project: project.name })}
                  title={t("projects.settings")}
                  onClick={() => setEditing(project)}
                >
                  <DIconSettings />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <ProjectDialog
          project={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}
