"use client";

import {
  DIconArrowLeft, DIconArrowRight, DIconBook, DIconContainer, DIconDatabase, DIconGlobe, DIconGrid, DIconLayers,
  DIconList, DIconRefreshCw,
} from "@dokedu/icons/react";
import { useCallback, useEffect, useState } from "react";
import { AppDialog } from "@/components/app-dialog";
import { SearchInput } from "@/components/search-input";
import { ServiceIcon } from "@/components/service-icon";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, type ResourceCatalogItem } from "@/lib/api";
import { catalogDescriptionsTr, defaultResourceCatalog } from "@/lib/catalog";
import { useLanguage, useText } from "@/lib/language";
import { matches } from "@/lib/search";
import type { Key } from "@/lib/text";

const CATEGORY_KEYS: Record<string, Key> = {
  all: "resource.allCategories",
  application: "resource.sectionApps",
  database: "resource.sectionDatabases",
  service: "resource.sectionServices",
  cms: "resource.cat.cms",
  automation: "resource.cat.automation",
  analytics: "resource.cat.analytics",
  monitoring: "resource.cat.monitoring",
  media: "resource.cat.media",
  storage: "resource.cat.storage",
  network: "resource.cat.network",
  security: "resource.cat.security",
  ai: "resource.cat.ai",
  devtools: "resource.cat.devtools",
  productivity: "resource.cat.productivity",
};

const ARROW_RIGHT = "→";

type Props = {
  environmentId: number;
  onBack: () => void;
  onSaved: (appId: number) => void;
};

export function ResourceChooser({ environmentId, onBack, onSaved }: Props) {
  const t = useText();
  const { language } = useLanguage();
  const [items, setItems] = useState<ResourceCatalogItem[]>(defaultResourceCatalog);
  const [publicIpv4, setPublicIpv4] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [view, setView] = useState<"list" | "grid">("list");
  const [picked, setPicked] = useState<ResourceCatalogItem | null>(null);
  const [reloading, setReloading] = useState(false);
  const [githubCount, setGithubCount] = useState(0);
  const [sshCount, setSshCount] = useState(0);

  const descOf = useCallback(
    (item: ResourceCatalogItem) => (language === "tr" ? (catalogDescriptionsTr[item.id] ?? item.description) : item.description),
    [language],
  );

  const loadCatalog = useCallback(async () => {
    setReloading(true);
    try {
      const res = await api.resourceCatalog();
      if (Array.isArray(res?.items) && res.items.length > 0) {
        setItems(res.items);
      }
      if (res?.publicIpv4) {
        setPublicIpv4(res.publicIpv4);
      }
    } catch {
      // Fallback catalog stays usable when offline or unmocked.
    } finally {
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .resourceCatalog()
      .then((res) => {
        if (active && Array.isArray(res?.items) && res.items.length > 0) {
          setItems(res.items);
        }
        if (active && res?.publicIpv4) {
          setPublicIpv4(res.publicIpv4);
        }
      })
      .catch(() => {
        // Fallback catalog stays usable when offline or unmocked.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .githubIntegrations()
      .then((res) => {
        if (active && Array.isArray(res?.items)) setGithubCount(res.items.length);
      })
      .catch(() => {});
    api
      .sshKeys()
      .then((keys) => {
        if (active && Array.isArray(keys)) setSshCount(keys.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const statusFor = useCallback(
    (item: ResourceCatalogItem): { badge?: string; actionLabel: string } => {
      if (item.id === "github-app" || (item.sourceType === "git" && item.name.toLowerCase().includes("github"))) {
        if (githubCount > 0) {
          return {
            badge: t("resource.connectedCount", { count: githubCount }),
            actionLabel: t("resource.selectRepo"),
          };
        }
      }
      if (item.requiresSsh && sshCount > 0) {
        return {
          badge: t("resource.sshReadyCount", { count: sshCount }),
          actionLabel: t("resource.addRepo"),
        };
      }
      return { actionLabel: t("resource.configure") };
    },
    [githubCount, sshCount, t],
  );

  const filtered = items.filter((item) => {
    const searchMatch = matches(`${item.name} ${descOf(item)} ${item.description} ${item.category} ${item.subtitle ?? ""}`, query);
    if (!searchMatch) return false;
    if (category === "all") return true;
    if (category === "application" || category === "database" || category === "service") {
      return item.kind === category;
    }
    return item.category === category;
  });

  const apps = filtered.filter((item) => item.kind === "application");
  const databases = filtered.filter((item) => item.kind === "database");
  const services = filtered.filter((item) => item.kind === "service");

  const filterOptions: [string, string][] = Object.entries(CATEGORY_KEYS).map(([val, key]) => [val, t(key)]);

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onBack}>
              <DIconArrowLeft />
              {t("action.back")}
            </Button>
            <h1 className="text-2xl font-bold tracking-tight">{t("resource.chooseTitle")}</h1>
          </div>
          <p className="text-sm text-muted-foreground">{t("resource.chooseSubtitle")}</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={reloading} onClick={() => void loadCatalog()}>
          <DIconRefreshCw className={reloading ? "animate-spin" : ""} />
          {t("resource.reload")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-60 flex-1">
          <SearchInput label={t("resource.searchCatalog")} value={query} onChange={setQuery} />
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border bg-background p-0.5">
            <Button
              type="button"
              variant={view === "list" ? "secondary" : "ghost"}
              size="icon"
              aria-label={t("resource.viewList")}
              title={t("resource.viewList")}
              onClick={() => setView("list")}
            >
              <DIconList className="size-4" />
            </Button>
            <Button
              type="button"
              variant={view === "grid" ? "secondary" : "ghost"}
              size="icon"
              aria-label={t("resource.viewGrid")}
              title={t("resource.viewGrid")}
              onClick={() => setView("grid")}
            >
              <DIconGrid className="size-4" />
            </Button>
          </div>
          <ChoiceMenu
            label={t("resource.allCategories")}
            className="h-10 min-w-48"
            value={category}
            options={filterOptions}
            onChange={setCategory}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">
          {t("resource.noMatchCatalog")}
        </p>
      ) : (
        <div className="space-y-6">
          {apps.length > 0 && (
            <CatalogSection
              icon={<DIconGlobe className="size-4 text-muted-foreground" />}
              title={t("resource.sectionApps")}
              items={apps}
              view={view}
              onConfigure={setPicked}
              descOf={descOf}
              statusFor={statusFor}
            />
          )}
          {databases.length > 0 && (
            <CatalogSection
              icon={<DIconDatabase className="size-4 text-muted-foreground" />}
              title={t("resource.sectionDatabases")}
              items={databases}
              view={view}
              onConfigure={setPicked}
              descOf={descOf}
              statusFor={statusFor}
            />
          )}
          {services.length > 0 && (
            <CatalogSection
              icon={<DIconLayers className="size-4 text-muted-foreground" />}
              title={t("resource.sectionServices")}
              banner={{ title: t("resource.trademarksTitle"), text: t("resource.trademarksText") }}
              items={services}
              view={view}
              onConfigure={setPicked}
              descOf={descOf}
              statusFor={statusFor}
            />
          )}
        </div>
      )}

      {picked && (
        <AppDialog
          key={picked.id}
          environmentId={environmentId}
          template={{ ...picked, description: descOf(picked) }}
          publicIpv4={publicIpv4}
          onClose={() => setPicked(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

function CatalogSection({
  icon,
  title,
  banner,
  items,
  view,
  onConfigure,
  descOf,
  statusFor,
}: {
  icon: React.ReactNode;
  title: string;
  banner?: { title: string; text: string };
  items: ResourceCatalogItem[];
  view: "list" | "grid";
  onConfigure: (item: ResourceCatalogItem) => void;
  descOf: (item: ResourceCatalogItem) => string;
  statusFor: (item: ResourceCatalogItem) => { badge?: string; actionLabel: string };
}) {
  const t = useText();

  const subtitleFor = (item: ResourceCatalogItem) => {
    if (item.subtitle) {
      return item.sourceType === "git" ? t("resource.cat.git") : t("resource.cat.docker");
    }
    if (item.kind === "database") {
      return t("resource.cat.database");
    }
    const key = CATEGORY_KEYS[item.category];
    return key ? t(key) : item.category;
  };

  return (
    <section className="overflow-hidden rounded-xl border border-b-2 bg-card">
      <div className="flex items-center justify-between gap-3 border-b bg-muted/40 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          {icon}
          {title}
        </h2>
        <span className="text-xs text-muted-foreground">{items.length}</span>
      </div>

      {banner && (
        <div className="border-b bg-violet-500/5 px-4 py-3 text-xs">
          <p className="font-semibold text-violet-600 dark:text-violet-400">{banner.title}</p>
          <p className="mt-0.5 text-muted-foreground">{banner.text}</p>
        </div>
      )}

      {view === "list" ? (
        <div className="divide-y">
          {items.map((item) => {
            const st = statusFor(item);
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-4 px-4 py-3 transition-colors hover:bg-muted/35">
                <div className="flex min-w-60 flex-1 items-center gap-3 md:flex-none md:w-72">
                  <ServiceIcon id={item.id} category={item.category} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{item.name}</span>
                      {item.beta && (
                        <span className="rounded bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-400">
                          {t("resource.beta")}
                        </span>
                      )}
                      {st.badge && (
                        <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {st.badge}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{subtitleFor(item)}</p>
                  </div>
                </div>

                <p className="min-w-60 flex-1 text-sm text-muted-foreground">{descOf(item)}</p>

                <div className="ml-auto flex items-center gap-1.5">
                  {item.docsUrl && (
                    <a
                      href={item.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${item.name}: ${t("resource.docs")}`}
                      title={t("resource.docs")}
                      className="grid size-8 place-items-center rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <DIconBook className="size-4" />
                    </a>
                  )}
                  {item.websiteUrl && (
                    <a
                      href={item.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${item.name}: ${t("resource.website")}`}
                      title={t("resource.website")}
                      className="grid size-8 place-items-center rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <DIconGlobe className="size-4" />
                    </a>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => onConfigure(item)}>
                    <span>{st.actionLabel}</span>
                    <span aria-hidden="true">{ARROW_RIGHT}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const st = statusFor(item);
            return (
              <div key={item.id} className="flex flex-col justify-between gap-4 rounded-xl border bg-background p-4 transition-colors hover:border-primary/40">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <ServiceIcon id={item.id} category={item.category} />
                      <div>
                        <p className="text-sm font-semibold leading-snug">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{subtitleFor(item)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {st.badge && (
                        <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {st.badge}
                        </span>
                      )}
                      {item.beta && (
                        <span className="rounded bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-400">
                          {t("resource.beta")}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{descOf(item)}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1">
                    {item.docsUrl && (
                      <a
                        href={item.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${item.name}: ${t("resource.docs")}`}
                        title={t("resource.docs")}
                        className="grid size-8 place-items-center rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <DIconBook className="size-3.5" />
                      </a>
                    )}
                    {item.websiteUrl && (
                      <a
                        href={item.websiteUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${item.name}: ${t("resource.website")}`}
                        title={t("resource.website")}
                        className="grid size-8 place-items-center rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <DIconGlobe className="size-3.5" />
                      </a>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => onConfigure(item)}>
                    <span>{st.actionLabel}</span>
                    <DIconArrowRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ResourceSourceIcon() {
  return <DIconContainer className="size-4" />;
}
