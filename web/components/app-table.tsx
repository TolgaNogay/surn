"use client";

import { DIconArrowLeft, DIconArrowRight, DIconChevronUp, DIconFolderGit } from "@dokedu/icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { App } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";

const PAGE = 50;
const sortable = { name: "resource.column", domain: "resource.domain" } as const;
type Key = keyof typeof sortable;

export function AppTable({ apps, onOpen }: { apps: App[]; onOpen: (app: App) => void }) {
  const t = useText();
  const { language } = useLanguage();
  const [sort, setSort] = useState<{ key: Key; down: boolean }>({ key: "name", down: false });
  const [wanted, setWanted] = useState(0);
  const pages = Math.ceil(apps.length / PAGE);
  const page = Math.min(wanted, pages - 1); // a search may leave fewer pages
  const first = page * PAGE;
  const sorted = [...apps].sort((a, b) => a[sort.key].localeCompare(b[sort.key], language) * (sort.down ? -1 : 1));

  const heading = (key: Key) => (
    <th scope="col" aria-sort={sort.key !== key ? "none" : sort.down ? "descending" : "ascending"} className="px-4 py-2.5 font-medium">
      <button
        type="button"
        onClick={() => setSort({ key, down: sort.key === key && !sort.down })}
        className={`flex items-center gap-1.5 rounded outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 ${sort.key === key ? "text-foreground" : ""}`}
      >
        {t(sortable[key])}
        {sort.key === key && <DIconChevronUp className={`size-3.5 ${sort.down ? "rotate-180" : ""}`} />}
      </button>
    </th>
  );

  return (
    <div className="overflow-hidden rounded-xl border border-b-2 bg-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-3xl text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {heading("name")}
              <th scope="col" className="px-4 py-2.5 font-medium">{t("resource.type")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("resource.status")}</th>
              {heading("domain")}
              <th scope="col" className="px-4 py-2.5 font-medium">{t("resource.server")}</th>
              <th scope="col" className="px-4 py-2.5 font-medium">{t("resource.tags")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {sorted.slice(first, first + PAGE).map((app) => (
              <tr key={app.id} className="hover:bg-muted/40">
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onOpen(app)}
                    className="flex items-center gap-3 rounded-lg font-semibold outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
                      <DIconFolderGit className="size-4" />
                    </span>
                    {app.name}
                  </button>
                </td>
                <td className="px-4 py-3 text-muted-foreground">{t("resource.app")}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="mr-2 inline-block size-2 rounded-full bg-foreground/30" />
                  {t("resource.notDeployed")}
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  {app.domain ? (
                    <a href={`https://${app.domain}`} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                      {app.domain}
                    </a>
                  ) : (
                    "-"
                  )}
                </td>
                <td className="px-4 py-3 text-muted-foreground">localhost</td>
                <td className="px-4 py-3 text-muted-foreground">-</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex min-h-12 items-center justify-between border-t px-4 text-xs text-muted-foreground">
        <p>
          {t("resource.range", { from: first + 1, to: Math.min(first + PAGE, apps.length), total: apps.length })}
        </p>
        {pages > 1 && (
          <div className="flex gap-1">
            <Button variant="outline" size="icon" aria-label={t("resource.previous")} disabled={page === 0} onClick={() => setWanted(page - 1)}>
              <DIconArrowLeft />
            </Button>
            <Button variant="outline" size="icon" aria-label={t("resource.next")} disabled={page === pages - 1} onClick={() => setWanted(page + 1)}>
              <DIconArrowRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
