"use client";

import { DIconCheck, DIconCopy, DIconPlug, DIconPlus } from "@dokedu/icons/react";
import Link from "next/link";
import { useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, ApiError, GitHubIntegration, GitHubRepo, toApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const PLACEHOLDER_NAME = "GitHub Prod";
const PLACEHOLDER_API_URL = "https://api.github.com";
const PLACEHOLDER_TOKEN = "ghp_...";
const PLACEHOLDER_APP_NAME = "surn-deploy";
const PLACEHOLDER_ORG = "acme-org";

export function startGitHubOAuth() {
  // The server starts OAuth with a cross-origin redirect.
  const endpoint = new URL("/api/integrations/github/oauth/start", window.location.origin);
  window.location.assign(endpoint);
}

export function GitHubIntegrationsPage() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.githubIntegrations);
  const [editing, setEditing] = useState<GitHubIntegration | "new" | null>(null);
  const [manifestOpen, setManifestOpen] = useState(false);
  const [asking, setAsking] = useState<number>();
  const [busyId, setBusyId] = useState<number>();
  const [reposFor, setReposFor] = useState<number>();
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [copiedRepo, setCopiedRepo] = useState<number>();
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [urlFlags] = useState(() => {
    if (typeof window === "undefined") return { connected: "", error: "" };
    const q = new URLSearchParams(window.location.search);
    return { connected: q.get("connected") ?? "", error: q.get("error") ?? "" };
  });

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const items = data.items;

  const fmtDate = (ts: number) =>
    new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(ts * 1000);

  async function testConnection(id: number) {
    setBusyId(id);
    setFailure(null);
    try {
      await api.testGitHubIntegration(id);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
      await reload();
    } finally {
      setBusyId(undefined);
    }
  }

  async function loadRepos(id: number) {
    if (reposFor === id) {
      setReposFor(undefined);
      return;
    }
    setBusyId(id);
    setFailure(null);
    try {
      const list = await api.githubIntegrationRepos(id);
      setRepos(list);
      setReposFor(id);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusyId(undefined);
    }
  }

  async function copyUrl(repoId: number, url: string) {
    try {
      if (!(await copyToClipboard(url))) throw new Error("copy failed");
      setCopiedRepo(repoId);
      setTimeout(() => setCopiedRepo(undefined), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function remove(id: number) {
    if (asking !== id) {
      setAsking(id);
      return;
    }
    setBusyId(id);
    setFailure(null);
    try {
      await api.deleteGitHubIntegration(id);
      setAsking(undefined);
      if (reposFor === id) setReposFor(undefined);
      await reload();
    } catch (e) {
      setAsking(undefined);
      setFailure(toApiError(e));
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{t("githubInt.description")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="lg" onClick={() => setManifestOpen(true)}>
            <DIconPlug />
            {t("githubInt.connectApp")}
          </Button>
          {data.oauthConfigured ? (
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                startGitHubOAuth();
              }}
            >
              {t("githubInt.connectOAuth")}
            </Button>
          ) : (
            <Link href="/settings/authentication#github" className={buttonVariants({ variant: "outline", size: "lg" })}>
              {t("githubInt.setupOAuth")}
            </Link>
          )}
          <Button variant="outline" size="lg" onClick={() => setEditing("new")}>
            <DIconPlus />
            {t("githubInt.add")}
          </Button>
        </div>
      </div>

      {urlFlags.connected && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-foreground">
          {t("githubInt.connectedBanner")}
        </div>
      )}

      {urlFlags.error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t("githubInt.errorBanner", { code: urlFlags.error })}
        </div>
      )}

      <FormError problem={failure} />

      {items.length === 0 ? (
        <EmptyPage icon={DIconPlug} title={t("githubInt.emptyTitle")} text={t("githubInt.emptyText")} />
      ) : (
        <SettingsCard title={t("menu.github")}>
          {items.map((item) => (
            <div key={item.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{item.name}</p>
                    {item.account && (
                      <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {`@${item.account}`}
                      </span>
                    )}
                    {item.lastStatus === "ok" && (
                      <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        {t("githubInt.connected")}
                      </span>
                    )}
                    {item.lastStatus && item.lastStatus !== "ok" && (
                      <span className="rounded-md border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
                        {item.lastStatus}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {item.apiUrl}
                    {item.appId ? ` · App #${item.appId}` : ""}
                    {item.lastCheckedAt > 0 ? ` · ${t("githubInt.checkedAt", { date: fmtDate(item.lastCheckedAt) })}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => void testConnection(item.id)}>
                    {t("githubInt.test")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => void loadRepos(item.id)}>
                    {t(reposFor === item.id ? "githubInt.hideRepos" : "githubInt.browseRepos")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => setEditing(item)}>
                    {t("githubInt.edit")}
                  </Button>
                  {asking === item.id && (
                    <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => setAsking(undefined)}>
                      {t("action.cancel")}
                    </Button>
                  )}
                  <Button variant="destructive" size="sm" disabled={busyId === item.id} onClick={() => void remove(item.id)}>
                    {t(asking === item.id ? "action.confirmDelete" : "profile.remove")}
                  </Button>
                </div>
              </div>

              {reposFor === item.id && (
                <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("githubInt.reposCount", { count: repos.length })}
                  </p>
                  {repos.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("githubInt.noRepos")}</p>
                  ) : (
                    <div className="divide-y divide-border/60">
                      {repos.map((rp) => (
                        <div key={rp.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate font-mono text-xs font-medium">{rp.fullName}</p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              {`${rp.defaultBranch} · ${rp.private ? t("githubInt.private") : t("githubInt.public")}`}
                            </p>
                          </div>
                          <Button variant="outline" size="sm" onClick={() => void copyUrl(rp.id, rp.cloneUrl)}>
                            {copiedRepo === rp.id ? <DIconCheck /> : <DIconCopy />}
                            {t(copiedRepo === rp.id ? "twoFactor.copied" : "githubInt.copyClone")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </SettingsCard>
      )}

      {editing && (
        <GitHubDialog
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}

      {manifestOpen && <GitHubManifestDialog onClose={() => setManifestOpen(false)} />}
    </div>
  );
}

export function GitHubManifestDialog({ onClose }: { onClose: () => void }) {
  const t = useText();
  const [name, setName] = useState(PLACEHOLDER_APP_NAME);
  const [organization, setOrganization] = useState("");
  const manifestSupported =
    typeof window === "undefined" ||
    (window.location.protocol === "https:" && !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname));

  async function submit() {
    const res = await api.prepareGitHubManifest(name, organization);
    const form = document.createElement("form");
    form.method = "POST";
    form.action = res.actionUrl;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "manifest";
    input.value = res.manifest;
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
  }

  return (
    <FormDialog
      icon={DIconPlug}
      title={t("githubInt.manifestTitle")}
      text={t("githubInt.manifestHint")}
      submitLabel={t("githubInt.manifestSubmit")}
      submitDisabled={!name.trim() || !manifestSupported}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("githubInt.appName")}
            placeholder={PLACEHOLDER_APP_NAME}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="organization"
            label={t("githubInt.organization")}
            hint={t("githubInt.organizationHint")}
            placeholder={PLACEHOLDER_ORG}
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
          />
          {!manifestSupported && (
            <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
              {t("githubInt.manifestHttpsRequired")}
            </p>
          )}
        </>
      )}
    </FormDialog>
  );
}

function GitHubDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: GitHubIntegration | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState(initial?.name ?? "");
  const [account, setAccount] = useState(initial?.account ?? "");
  const [apiUrl, setApiUrl] = useState(initial?.apiUrl ?? PLACEHOLDER_API_URL);
  const [appId, setAppId] = useState(initial?.appId ?? "");
  const [installationId, setInstallationId] = useState(initial?.installationId ?? "");
  const [token, setToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");

  async function submit() {
    if (initial) {
      await api.updateGitHubIntegration(initial.id, {
        name,
        account,
        apiUrl,
        appId,
        installationId,
        token: token || undefined,
        webhookSecret: webhookSecret || undefined,
      });
    } else {
      await api.createGitHubIntegration({
        name,
        account,
        apiUrl,
        appId,
        installationId,
        token,
        webhookSecret: webhookSecret || undefined,
      });
    }
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconPlug}
      title={t(initial ? "githubInt.editTitle" : "githubInt.addTitle")}
      text={t("githubInt.addHint")}
      submitLabel={t(initial ? "action.save" : "action.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("githubInt.name")}
            placeholder={PLACEHOLDER_NAME}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="token"
            type="password"
            label={t("githubInt.token")}
            placeholder={initial ? t("githubInt.keepSecret") : PLACEHOLDER_TOKEN}
            required={!initial}
            autoComplete="off"
            error={errors.token}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <Field
            name="apiUrl"
            label={t("githubInt.apiUrl")}
            placeholder={PLACEHOLDER_API_URL}
            error={errors.apiUrl}
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="account"
              label={t("githubInt.account")}
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
            <Field
              name="appId"
              label={t("githubInt.appId")}
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="installationId"
              label={t("githubInt.installationId")}
              value={installationId}
              onChange={(e) => setInstallationId(e.target.value)}
            />
            <Field
              name="webhookSecret"
              type="password"
              label={t("githubInt.webhookSecret")}
              placeholder={initial?.hasWebhookSecret ? t("githubInt.keepSecret") : ""}
              autoComplete="off"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
            />
          </div>
        </>
      )}
    </FormDialog>
  );
}
