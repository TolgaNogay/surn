"use client";

import { DIconCheck, DIconCopy, DIconKey, DIconPlus } from "@dokedu/icons/react";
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
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, CreateAPIKeyResponse, toApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const ELLIPSIS = "…";
const SCOPE_OPTIONS = ["read", "write", "deploy", "admin"] as const;
const EXPIRY_OPTIONS = ["0", "30", "90", "365"] as const;
const SCOPE_LABELS = {
  read: "apiKeys.scope.read",
  write: "apiKeys.scope.write",
  deploy: "apiKeys.scope.deploy",
  admin: "apiKeys.scope.admin",
} as const;
const EXPIRY_LABELS = {
  "0": "apiKeys.expiry.0",
  "30": "apiKeys.expiry.30",
  "90": "apiKeys.expiry.90",
  "365": "apiKeys.expiry.365",
} as const;
const PLACEHOLDER_NAME = "ci-deploy";

export function APIKeysPage() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.apiKeys);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<CreateAPIKeyResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [asking, setAsking] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [now] = useState(() => Date.now());

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const fmtDate = (ts: number) =>
    new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(ts * 1000);

  async function copyToken(token: string) {
    try {
      if (!(await copyToClipboard(token))) throw new Error("copy failed");
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function remove(id: number) {
    if (asking !== id) {
      setAsking(id);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.deleteAPIKey(id);
      setAsking(undefined);
      await reload();
    } catch (e) {
      setAsking(undefined);
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{t("apiKeys.description")}</p>
        <Button size="lg" onClick={() => setAdding(true)}>
          <DIconPlus />
          {t("apiKeys.add")}
        </Button>
      </div>

      {!data.apiAccess && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          <div>
            <p className="font-medium text-foreground">{t("apiKeys.disabledTitle")}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("apiKeys.disabledText")}</p>
          </div>
          <Link href="/settings/advanced" className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t("apiKeys.openAdvanced")}
          </Link>
        </div>
      )}

      {created && (
        <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">{t("apiKeys.createdTitle", { name: created.key.name })}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("apiKeys.createdHint")}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setCreated(null)}>
              {t("apiKeys.dismiss")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border bg-background px-3 py-2 font-mono text-xs text-foreground">
              {created.token}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copyToken(created.token)}>
              {copiedToken ? <DIconCheck /> : <DIconCopy />}
              {t(copiedToken ? "twoFactor.copied" : "twoFactor.copy")}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg border bg-background/80 px-3 py-2 font-mono text-xs text-muted-foreground">
            {`curl -H "Authorization: Bearer ${created.token}" <panel-url>/api/projects`}
          </pre>
        </div>
      )}

      <FormError problem={failure} />

      {data.keys.length === 0 ? (
        <EmptyPage icon={DIconKey} title={t("apiKeys.emptyTitle")} text={t("apiKeys.emptyText")} />
      ) : (
        <SettingsCard title={t("menu.apiKeys")}>
          {data.keys.map((key) => {
            const expired = key.expiresAt > 0 && key.expiresAt * 1000 <= now;
            return (
              <div key={key.id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{key.name}</p>
                    <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {t(SCOPE_LABELS[key.scopes])}
                    </span>
                    {expired && (
                      <span className="rounded-md border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
                        {t("apiKeys.expired")}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {`${key.prefix}${ELLIPSIS}`}
                    {" · "}
                    {t("apiKeys.createdAt", { date: fmtDate(key.createdAt) })}
                    {" · "}
                    {key.lastUsedAt > 0
                      ? t("apiKeys.lastUsedAt", { date: fmtDate(key.lastUsedAt) })
                      : t("apiKeys.neverUsed")}
                    {key.lastUsedIp && ` · ${key.lastUsedIp}`}
                    {" · "}
                    {key.expiresAt > 0
                      ? t("apiKeys.expiresAt", { date: fmtDate(key.expiresAt) })
                      : t("apiKeys.neverExpires")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {asking === key.id && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setAsking(undefined)}>
                      {t("action.cancel")}
                    </Button>
                  )}
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => void remove(key.id)}>
                    {t(asking === key.id ? "action.confirmDelete" : "apiKeys.revoke")}
                  </Button>
                </div>
              </div>
            );
          })}
        </SettingsCard>
      )}

      {adding && (
        <AddAPIKeyDialog
          onClose={() => setAdding(false)}
          onCreated={async (res) => {
            setAdding(false);
            setCopiedToken(false);
            setCreated(res);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function AddAPIKeyDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (res: CreateAPIKeyResponse) => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<(typeof SCOPE_OPTIONS)[number]>("read");
  const [expiry, setExpiry] = useState<(typeof EXPIRY_OPTIONS)[number]>("90");

  async function submit() {
    const res = await api.createAPIKey(name, scopes, Number(expiry));
    await onCreated(res);
  }

  return (
    <FormDialog
      icon={DIconKey}
      title={t("apiKeys.addTitle")}
      text={t("apiKeys.addHint")}
      submitLabel={t("apiKeys.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("apiKeys.name")}
            placeholder={PLACEHOLDER_NAME}
            autoComplete="off"
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("apiKeys.scopes")}</label>
            <ChoiceMenu
              label={t("apiKeys.scopes")}
              value={scopes}
              onChange={(v) => setScopes(v as (typeof SCOPE_OPTIONS)[number])}
              options={SCOPE_OPTIONS.map((s) => [s, t(SCOPE_LABELS[s])] as const)}
              className="w-full"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("apiKeys.expiration")}</label>
            <ChoiceMenu
              label={t("apiKeys.expiration")}
              value={expiry}
              onChange={(v) => setExpiry(v as (typeof EXPIRY_OPTIONS)[number])}
              options={EXPIRY_OPTIONS.map((d) => [d, t(EXPIRY_LABELS[d])] as const)}
              className="w-full"
            />
          </div>
        </>
      )}
    </FormDialog>
  );
}
