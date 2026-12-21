"use client";

import { DIconGrid, DIconLayers, DIconPlus, DIconSettings } from "@dokedu/icons/react";
import Link from "next/link";
import { useState } from "react";
import { ProjectDialog } from "@/components/project-dialog";
import { Table } from "@/components/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { environmentPath, projectIconPath, type Project } from "@/lib/api";
import { useText } from "@/lib/language";

export function ProjectTable({ projects, onChanged }: { projects: Project[]; onChanged: () => void }) {
  const t = useText();
  const [editing, setEditing] = useState<Project | null>(null);
  return (
    <>
      <Table headings={[t("overview.project"), t("overview.contents"), t("overview.description"), <span key="actions" className="sr-only">{t("overview.actions")}</span>]}>
        {projects.map((project) => {
          const path = environmentPath(project.environments[0].id);
          const environments = t("projects.environments", { count: project.environments.length });
          const resources = t("projects.resources", { count: project.resources });
          return (
            <tr key={project.id} className="hover:bg-muted/40">
              <td className="px-4 py-3">
                <Link href={path} className="flex items-center gap-3 rounded-lg font-semibold outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border bg-background text-muted-foreground">
                    {project.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={projectIconPath(project)} alt={project.name} className="size-full object-cover" />
                    ) : (
                      <DIconGrid className="size-4" />
                    )}
                  </span>
                  {project.name}
                </Link>
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                <span title={environments} className="mr-3 inline-flex items-center gap-1.5">
                  <DIconLayers className="size-4" />
                  <span aria-hidden>{project.environments.length}</span>
                  <span className="sr-only">{environments}</span>
                </span>
                <span title={resources} className="inline-flex items-center gap-1.5">
                  <DIconGrid className="size-4" />
                  <span aria-hidden>{project.resources}</span>
                  <span className="sr-only">{resources}</span>
                </span>
              </td>
              <td className="max-w-60 truncate px-4 py-3 text-muted-foreground">{project.description || "-"}</td>
              <td className="px-4 py-3">
                <div className="flex justify-end">
                  <Link
                    href={`${path}&new=1`}
                    aria-label={t("projects.addTo", { project: project.name })}
                    title={t("resource.new")}
                    className={buttonVariants({ variant: "ghost", size: "icon" })}
                  >
                    <DIconPlus />
                  </Link>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("projects.settingsOf", { project: project.name })}
                    title={t("projects.settings")}
                    onClick={() => setEditing(project)}
                  >
                    <DIconSettings />
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </Table>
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
