"use client";

import { DIconPackageOpen, DIconPlus } from "@dokedu/icons/react";
import Link from "next/link";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { ProjectCards } from "@/components/project-cards";
import { TwoFactorReminder } from "@/components/two-factor-reminder";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

export function Overview() {
  const t = useText();
  const { data: projects, error, reload } = useLoaded(api.projects);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <TwoFactorReminder />
      {error && <LoadError problem={error} onRetry={reload} />}
      {projects?.length === 0 && (
        <EmptyPage
          icon={DIconPackageOpen}
          title={t("projects.emptyTitle")}
          text={t("overview.emptyText")}
          action={
            <Link href="/projects" className={buttonVariants({ size: "lg", className: "px-3" })}>
              <DIconPlus />
              {t("overview.goToProjects")}
            </Link>
          }
        />
      )}
      {projects && projects.length > 0 && (
        <section className="mt-2 space-y-3">
          <h2 className="font-semibold">{t("overview.yourProjects")}</h2>
          <ProjectCards projects={projects} onChanged={reload} />
        </section>
      )}
    </div>
  );
}
