"use client";

import { DIconChevronLeft } from "@dokedu/icons/react";
import { useSearchParams } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { appPath } from "@/lib/api";
import { appMenu } from "@/lib/app-menu";
import { useText } from "@/lib/language";

/** Takes the place of the menu while an app is open. */
export function AppMenu({ slug, narrow }: { slug: string; narrow: boolean }) {
  const t = useText();
  const id = Number(useSearchParams().get("id"));
  return (
    <>
      <NavLink href="/projects" icon={DIconChevronLeft} title={t("menu.projects")} active={false} narrow={narrow} />
      {appMenu.map((group, i) => (
        <ul key={i} className="space-y-1 border-t pt-4">
          {group.map((section) => (
            <li key={section.slug}>
              <NavLink
                href={appPath(id, section.slug)}
                icon={section.icon}
                title={t(section.title)}
                active={section.slug === slug}
                narrow={narrow}
                danger={section.danger}
              />
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}
