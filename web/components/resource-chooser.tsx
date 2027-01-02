"use client";

import {
  DIconArrowLeft, DIconArrowRight, DIconBook, DIconContainer, DIconDatabase, DIconGlobe, DIconGrid, DIconLayers,
  DIconList, DIconRefreshCw,
} from "@dokedu/icons/react";
import { useCallback, useEffect, useState } from "react";
import { GitSetup, providerFor } from "@/components/git-setup";
import { AppDialog } from "@/components/app-dialog";
import { Field } from "@/components/field";
import { SearchInput } from "@/components/search-input";
import { ServiceIcon } from "@/components/service-icon";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Label } from "@/components/ui/label";
import { api, type GitConnection, type MigrationSource, type ResourceCatalogItem } from "@/lib/api";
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
  const [checking, setChecking] = useState<ResourceCatalogItem | null>(null);
  const [connection, setConnection] = useState<GitConnection | null>(null);
  function configure(item: ResourceCatalogItem) {
    setConnection(null);
    setChecking(providerFor(item.id) ? item : null);
    setPicked(providerFor(item.id) ? null : item);
  }
  const [reloading, setReloading] = useState(false);
  const [githubCount, setGithubCount] = useState(0);
  const [sshCount, setSshCount] = useState(0);
  const [importCompose, setImportCompose] = useState(false);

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

      {importCompose ? (
        <ComposeImport environmentId={environmentId} onBack={() => setImportCompose(false)} onSaved={onSaved} />
      ) : (
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={() => setImportCompose(true)}>
            {t("migration.importCompose")}
          </Button>
        </div>
      )}

      {!importCompose && <>

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 sm:min-w-60">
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
              onConfigure={configure}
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
              onConfigure={configure}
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
              onConfigure={configure}
              descOf={descOf}
              statusFor={statusFor}
            />
          )}
        </div>
      )}

      {checking && (
        <GitSetup
          key={checking.id}
          item={checking}
          onClose={() => setChecking(null)}
          onReady={(account) => {
            setConnection(account);
            setPicked(checking);
            setChecking(null);
          }}
        />
      )}
      {picked && (
        <AppDialog
          key={picked.id}
          connection={connection}
          environmentId={environmentId}
          template={{ ...picked, description: descOf(picked) }}
          publicIpv4={publicIpv4}
          onClose={() => setPicked(null)}
          onSaved={onSaved}
        />
      )}
      </>}
    </div>
  );
}

function ComposeImport({ environmentId, onBack, onSaved }: { environmentId: number; onBack: () => void; onSaved: (id: number) => void }) {
  const t = useText();
  const [provider, setProvider] = useState<"coolify" | "dokploy">("coolify");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [sources, setSources] = useState<MigrationSource[]>([]);
  const [selectedSource, setSelectedSource] = useState<MigrationSource | null>(null);
  const [scanning, setScanning] = useState(false);
  const [yaml, setYaml] = useState("");
  const [name, setName] = useState("");
  const [port, setPort] = useState("3000");
  const [domain, setDomain] = useState("");
  const [primary, setPrimary] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const services = composeServiceNames(yaml);

  async function scan() {
    setScanning(true);
    setError("");
    try {
      const result = await api.scanMigrationSource(provider, baseUrl, token);
      setSources(result.items ?? []);
      setToken("");
    } catch {
      setError(t("migration.scanFailed"));
    } finally {
      setScanning(false);
    }
  }

  function selectSource(source: MigrationSource) {
    setName(source.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40));
    setDomain(source.domain ?? "");
    setSelectedSource(source);
    setYaml(source.composeYaml ?? "");
    const found = composeServiceNames(source.composeYaml ?? "");
    setPrimary(found[0] ?? "");
    setPort(source.kind === "database" ? "5432" : "3000");
    setSources([]);
  }

  function updateYaml(value: string) {
    setSelectedSource(null);
    setYaml(value);
    const found = composeServiceNames(value);
    setPrimary((current) => found.includes(current) ? current : (found[0] ?? ""));
    if (!name.trim()) setName(found[0]?.replace(/[^a-z0-9-]+/gi, "-").toLowerCase() || "imported-stack");
  }

  function loadDemo() {
    const example = [
      "services:",
      "  web:",
      "    image: nginx:alpine",
      "    ports:",
      "      - 80:80",
      "  cache:",
      "    image: redis:7-alpine",
    ].join("\n");
    setSelectedSource(null);
    setYaml(example);
    setName("demo-stack");
    setDomain("");
    setPort("80");
    setPrimary("web");
    setSources([]);
    setError("");
  }

  async function submit() {
    const parsedPort = Number(port);
    const isCompose = !!yaml.trim() && services.length > 0;
    if ((!isCompose && !selectedSource?.repository && !selectedSource?.image) || (isCompose && !primary) || !name.trim() || !Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError(t("migration.invalidCompose"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const app = await api.createApp(environmentId, {
        name: name.trim(), description: t("migration.description"), repo: isCompose ? "" : (selectedSource?.repository ?? ""),
        branch: selectedSource?.branch ?? "", domain: domain.trim(), port: parsedPort,
        kind: selectedSource?.kind ?? "application",
        sourceType: isCompose ? "compose" : selectedSource?.image ? "image" : "git",
        ...(isCompose ? { composeYaml: yaml, primaryService: primary } : {}),
        ...(selectedSource?.image ? { image: selectedSource.image } : {}),
      });
      onSaved(app.id);
    } catch {
      setError(t("migration.importFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="w-full max-w-5xl space-y-5 rounded-xl border bg-card p-5 sm:p-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t("migration.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("migration.subtitle")}</p>
      </div>
      {selectedSource && <p className="rounded-lg border p-3 text-sm"><span className="font-medium">{selectedSource.name}</span><span className="ml-2 break-all text-muted-foreground">{selectedSource.repository || selectedSource.image || t("migration.composeSelected")}</span></p>}
      <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
        <p className="text-sm font-medium">{t("migration.connectTitle")}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-2">
            <Label>{t("migration.provider")}</Label>
            <ChoiceMenu label={t("migration.provider")} className="h-10 w-full" value={provider} options={[["coolify", "Coolify"], ["dokploy", "Dokploy"]]} onChange={(value) => setProvider(value as "coolify" | "dokploy")} />
          </div>
          <Field name="migration-provider-url" label={t("migration.apiAddress")} value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={t("migration.apiAddressPlaceholder")} />
          <Field name="migration-provider-token" label={t("migration.apiToken")} type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">{t("migration.tokenEphemeral")}</span>
          <Button type="button" variant="outline" disabled={scanning || !baseUrl.trim() || !token.trim()} onClick={() => void scan()}>{scanning ? t("migration.scanning") : t("migration.scan")}</Button>
        </div>
        {sources.length > 0 && <div className="space-y-2" aria-label={t("migration.sourcesFound")}>
          <p className="text-sm font-medium">{t("migration.sourcesFound", { count: sources.length })}</p>
          <div className="max-h-64 divide-y overflow-y-auto rounded-lg border bg-background">
            {sources.map((source) => <div key={`${source.kind}:${source.id}`} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div className="min-w-0"><p className="truncate font-medium">{source.name}</p><p className="truncate text-xs text-muted-foreground">{source.kind}{source.domain ? ` · ${source.domain}` : ""}{source.repository ? ` · ${source.repository}` : ""}</p></div>
              <Button type="button" size="sm" variant="outline" disabled={!source.composeYaml && !source.repository && !source.image} onClick={() => selectSource(source)}>{source.composeYaml || source.repository || source.image ? t("migration.useSource") : t("migration.composeUnavailable")}</Button>
            </div>)}
          </div>
        </div>}
      </div>
      {(!selectedSource || yaml) && <div className="space-y-2">
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="outline" onClick={loadDemo}>{t("migration.loadDemo")}</Button>
        </div>
        <Field name="migration-compose" label={t("migration.composeLabel")} className="font-mono text-xs" multiline={14} value={yaml} onChange={(event) => updateYaml(event.target.value)} placeholder={'services:\n  web:\n    image: nginx:alpine'} />
        <p className="text-xs text-muted-foreground">{t("migration.demoNote")}</p>
      </div>}
      {services.length > 0 && <p className="text-sm text-muted-foreground">{t("migration.servicesFound", { count: services.length })}{": "}{services.join(", ")}</p>}
      <div className={`grid gap-4 sm:grid-cols-2 ${services.length > 0 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Field name="migration-name" label={t("resource.name")} value={name} onChange={(event) => setName(event.target.value)} />
        <Field name="migration-domain" label={t("resource.domainOptional")} value={domain} onChange={(event) => setDomain(event.target.value)} />
        <Field name="migration-port" label={t("migration.internalPort")} inputMode="numeric" value={port} onChange={(event) => setPort(event.target.value)} />
        {services.length > 0 && <div className="space-y-2">
          <Label htmlFor="migration-primary">{t("resource.primaryService")}</Label>
          <ChoiceMenu label={t("resource.primaryService")} className="h-10 w-full" value={primary} options={services.map((service) => [service, service] as [string, string])} onChange={setPrimary} />
        </div>}
      </div>
      <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">{t("migration.safetyNote")}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" onClick={onBack}>{t("action.back")}</Button>
        <Button type="button" disabled={saving || (yaml.trim() ? services.length === 0 : !selectedSource?.repository && !selectedSource?.image)} onClick={() => void submit()}>{t("migration.createDraft")}</Button>
      </div>
    </section>
  );
}

function composeServiceNames(yaml: string): string[] {
  const lines = yaml.replace(/\r/g, "").split("\n");
  const start = lines.findIndex((line) => /^services\s*:\s*(?:#.*)?$/.test(line));
  if (start < 0) return [];
  const indent = lines.slice(start + 1).map((line) => line.match(/^(\s*)\S/)?.[1].length).find((value) => value !== undefined);
  if (indent === undefined) return [];
  const result: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !line.trimStart().startsWith("#") && (line.match(/^\s*/)?.[0].length ?? 0) < indent) break;
    const match = line.match(new RegExp(`^\\s{${indent}}([A-Za-z0-9_.-]+):\\s*(?:#.*)?$`));
    if (match) result.push(match[1]);
  }
  return result;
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
      if (item.id === "pursae") return item.subtitle;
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
                <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none md:w-72">
                  <ServiceIcon id={item.id} category={item.category} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{item.name}</span>
                      {item.id === "pursae" && <span className="shrink-0 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-600 dark:border-red-400/30 dark:bg-red-400/10 dark:text-red-300">{"Türk Yapımı"}</span>}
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

                <p className="min-w-0 flex-1 text-sm text-muted-foreground">{descOf(item)}</p>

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
