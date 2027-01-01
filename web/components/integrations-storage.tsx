"use client";

import { DIconDatabase, DIconPlus } from "@dokedu/icons/react";
import { useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, StorageIntegration, toApiError } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const PROVIDERS = ["s3", "r2", "minio", "spaces", "b2", "other"] as const;
const PROVIDER_LABELS = {
  s3: "storageInt.provider.s3",
  r2: "storageInt.provider.r2",
  minio: "storageInt.provider.minio",
  spaces: "storageInt.provider.spaces",
  b2: "storageInt.provider.b2",
  other: "storageInt.provider.other",
} as const;

const PLACEHOLDER_NAME = "Cloudflare R2";
const PLACEHOLDER_ENDPOINT = "https://s3.us-east-1.amazonaws.com";
const PLACEHOLDER_REGION = "us-east-1";
const PLACEHOLDER_BUCKET = "surn-backups";

const PROVIDER_PRESETS: Record<
  (typeof PROVIDERS)[number],
  { endpoint: string; region: string; forcePathStyle: boolean }
> = {
  s3: { endpoint: "https://s3.us-east-1.amazonaws.com", region: "us-east-1", forcePathStyle: false },
  r2: { endpoint: "https://<ACCOUNT_ID>.r2.cloudflarestorage.com", region: "auto", forcePathStyle: false },
  minio: { endpoint: "http://localhost:9000", region: "us-east-1", forcePathStyle: true },
  spaces: { endpoint: "https://nyc3.digitaloceanspaces.com", region: "nyc3", forcePathStyle: false },
  b2: { endpoint: "https://s3.us-west-004.backblazeb2.com", region: "us-west-004", forcePathStyle: false },
  other: { endpoint: "", region: "", forcePathStyle: false },
};

export function StorageIntegrationsPage() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.storageIntegrations);
  const [editing, setEditing] = useState<StorageIntegration | "new" | null>(null);
  const [asking, setAsking] = useState<number>();
  const [busyId, setBusyId] = useState<number>();
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const fmtDate = (ts: number) =>
    new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(ts * 1000);

  async function validateTarget(id: number) {
    setBusyId(id);
    setFailure(null);
    try {
      await api.validateStorageIntegration(id);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
      await reload();
    } finally {
      setBusyId(undefined);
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
      await api.deleteStorageIntegration(id);
      setAsking(undefined);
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
        <p className="text-sm text-muted-foreground">{t("storageInt.description")}</p>
        <Button size="lg" onClick={() => setEditing("new")}>
          <DIconPlus />
          {t("storageInt.add")}
        </Button>
      </div>

      <FormError problem={failure} />

      {data.length === 0 ? (
        <EmptyPage icon={DIconDatabase} title={t("storageInt.emptyTitle")} text={t("storageInt.emptyText")} />
      ) : (
        <SettingsCard title={t("menu.storage")}>
          {data.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{item.name}</p>
                  <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {t(PROVIDER_LABELS[item.provider])}
                  </span>
                  <span
                    className={
                      item.validated
                        ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                        : "rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                    }
                  >
                    {t(item.validated ? "storageInt.validated" : "storageInt.unvalidated")}
                  </span>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {`${item.bucket}${item.prefix ? `/${item.prefix}` : ""} · ${item.endpoint} (${item.region})`}
                  {item.validatedAt > 0 ? ` · ${t("storageInt.validatedAt", { date: fmtDate(item.validatedAt) })}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => void validateTarget(item.id)}>
                  {t("storageInt.validate")}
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
          ))}
        </SettingsCard>
      )}

      {editing && (
        <StorageDialog
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function StorageDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: StorageIntegration | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState(initial?.name ?? "");
  const [provider, setProvider] = useState<(typeof PROVIDERS)[number]>(initial?.provider ?? "s3");
  const [endpoint, setEndpoint] = useState(initial?.endpoint ?? PLACEHOLDER_ENDPOINT);
  const [region, setRegion] = useState(initial?.region ?? PLACEHOLDER_REGION);
  const [bucket, setBucket] = useState(initial?.bucket ?? "");
  const [prefix, setPrefix] = useState(initial?.prefix ?? "");
  const [accessKey, setAccessKey] = useState(initial?.accessKey ?? "");
  const [secretKey, setSecretKey] = useState("");
  const [forcePathStyle, setForcePathStyle] = useState(initial?.forcePathStyle ?? false);

  function changeProvider(next: (typeof PROVIDERS)[number]) {
    const prevPreset = PROVIDER_PRESETS[provider];
    const nextPreset = PROVIDER_PRESETS[next];
    setProvider(next);
    if (initial) return;
    if (!endpoint || endpoint === prevPreset.endpoint) {
      setEndpoint(nextPreset.endpoint);
    }
    if (!region || region === prevPreset.region) {
      setRegion(nextPreset.region);
    }
    setForcePathStyle(nextPreset.forcePathStyle);
  }

  async function submit() {
    if (initial) {
      await api.updateStorageIntegration(initial.id, {
        name,
        provider,
        endpoint,
        region,
        bucket,
        prefix,
        accessKey,
        secretKey: secretKey || undefined,
        forcePathStyle,
      });
    } else {
      await api.createStorageIntegration({
        name,
        provider,
        endpoint,
        region,
        bucket,
        prefix,
        accessKey,
        secretKey,
        forcePathStyle,
      });
    }
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconDatabase}
      title={t(initial ? "storageInt.editTitle" : "storageInt.addTitle")}
      text={t("storageInt.addHint")}
      submitLabel={t(initial ? "action.save" : "action.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("storageInt.name")}
            placeholder={PLACEHOLDER_NAME}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("storageInt.provider")}</label>
            <ChoiceMenu
              label={t("storageInt.provider")}
              value={provider}
              onChange={(v) => changeProvider(v as (typeof PROVIDERS)[number])}
              options={PROVIDERS.map((p) => [p, t(PROVIDER_LABELS[p])] as const)}
              className="w-full"
            />
          </div>
          <Field
            name="endpoint"
            label={t("storageInt.endpoint")}
            placeholder={PROVIDER_PRESETS[provider].endpoint || PLACEHOLDER_ENDPOINT}
            required
            error={errors.endpoint}
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="region"
              label={t("storageInt.region")}
              placeholder={PROVIDER_PRESETS[provider].region || PLACEHOLDER_REGION}
              value={region}
              onChange={(e) => setRegion(e.target.value)}
            />
            <Field
              name="bucket"
              label={t("storageInt.bucket")}
              placeholder={PLACEHOLDER_BUCKET}
              required
              error={errors.bucket}
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
            />
          </div>
          <Field
            name="prefix"
            label={t("storageInt.prefix")}
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="accessKey"
              label={t("storageInt.accessKey")}
              required
              autoComplete="off"
              error={errors.accessKey}
              value={accessKey}
              onChange={(e) => setAccessKey(e.target.value)}
            />
            <Field
              name="secretKey"
              type="password"
              label={t("storageInt.secretKey")}
              placeholder={initial?.hasSecret ? t("githubInt.keepSecret") : ""}
              required={!initial}
              autoComplete="off"
              error={errors.secretKey}
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={forcePathStyle}
              onChange={(e) => setForcePathStyle(e.target.checked)}
              className="size-4 rounded border-input"
            />
            <span>{t("storageInt.forcePathStyle")}</span>
          </label>
        </>
      )}
    </FormDialog>
  );
}
