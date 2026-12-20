"use client";

import { DIconPackageOpen, DIconPlus } from "@dokedu/icons/react";
import Link from "next/link";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { ProjectCards } from "@/components/project-cards";
import { TwoFactorReminder } from "@/components/two-factor-reminder";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useLoaded } from "@/lib/loaded";

export function Overview() {
  const { data: projects, error, reload } = useLoaded(api.projects);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <TwoFactorReminder />
      {error && <LoadError message={error} onRetry={reload} />}
      {projects?.length === 0 && (
        <EmptyPage
          icon={DIconPackageOpen}
          title="Henüz projen yok."
          text="İlk projeni Projeler sayfasından oluştur."
          action={
            <Link href="/projects" className={buttonVariants({ size: "lg", className: "px-3" })}>
              <DIconPlus />
              Projelere Git
            </Link>
          }
        />
      )}
      {projects && projects.length > 0 && (
        <section className="mt-2 space-y-3">
          <h2 className="font-semibold">Projelerin</h2>
          <ProjectCards projects={projects} onChanged={reload} />
        </section>
      )}
    </div>
  );
}
