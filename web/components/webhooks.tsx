"use client";

import { DIconCheck, DIconCopy, DIconEye, DIconEyeOff } from "@dokedu/icons/react";
import { useCallback, useState, useSyncExternalStore, type FormEvent } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type WebhookConfig } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts, type Key } from "@/lib/text";

const secretMask = "••••••••••••••••••••••••••••••••";
const emptySubscribe = () => () => {};

const triggerStatusTone: Record<string, "good" | "bad" | "quiet"> = {
  triggered: "good",
  ping: "good",
  invalid_signature: "bad",
  ignored_branch: "quiet",
  ignored_event: "quiet",
};

const triggerStatusKey: Record<string, Key> = {
  triggered: "webhooks.status.triggered",
  ping: "webhooks.status.ping",
  invalid_signature: "webhooks.status.invalidSignature",
  ignored_branch: "webhooks.status.ignoredBranch",
  ignored_event: "webhooks.status.ignoredEvent",
};

export function Webhooks() {
  const t = useText();
  const { language } = useLanguage();
  const { app } = useApp();
  const origin = useSyncExternalStore(emptySubscribe, () => window.location.origin, () => "");
  const { data: loaded, error: loadError, reload } = useLoaded(useCallback(() => api.webhook(app.id), [app.id]));
  const [override, setOverride] = useState<WebhookConfig | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<"url" | "secret" | "curl" | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const data = override ?? loaded;
  if (loadError && !data) return <LoadError problem={loadError} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const currentBranch = branch ?? data.branch;
  const fullUrl = origin ? `${origin}${data.path}` : data.path;
  const dirty = currentBranch !== data.branch;
  const fields = fieldTexts(t, failure?.fields);

  async function save(enabled: boolean, nextBranch: string) {
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      const updated = await api.saveWebhook(app.id, { enabled, branch: nextBranch });
      setOverride(updated);
      setBranch(null);
      setSaved(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy(kind: "url" | "secret" | "curl", value: string) {
    try {
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function revealOrHide() {
    if (secret !== null) {
      setSecret(null);
      return;
    }
    setFailure(null);
    setBusy(true);
    try {
      const res = await api.webhookSecret(app.id);
      setSecret(res.secret);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    setFailure(null);
    try {
      const value = secret ?? (await api.webhookSecret(app.id)).secret;
      if (secret === null) setSecret(value);
      await copy("secret", value);
    } catch (e) {
      setFailure(toApiError(e));
    }
  }

  async function rotate(target: { token?: boolean; secret?: boolean }) {
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      const res = await api.rotateWebhook(app.id, target);
      setOverride(res);
      if (target.secret) setSecret(res.secret);
      setSaved(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  const lastWhen =
    data.lastTriggeredAt > 0
      ? new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(data.lastTriggeredAt * 1000)
      : "";
  const statusKey = triggerStatusKey[data.lastStatus];
  const curlCommand = `curl -X POST ${fullUrl} -H "Authorization: Bearer ${secret ?? "<WEBHOOK_SECRET>"}"`;

  return (
    <>
      <SettingsCard title={t("section.webhooks")}>
        <label className="flex cursor-pointer items-center justify-between gap-4 text-sm hover:bg-muted/30">
          <span className="min-w-0">
            <span className="block font-medium">{t("webhooks.enabled")}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{t("webhooks.enabledHint")}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={t("webhooks.enabled")}
            disabled={busy}
            checked={data.enabled}
            onChange={(e) => void save(e.target.checked, currentBranch)}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 transition-colors peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-checked:*:translate-x-4"
          >
            <span className="size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform" />
          </span>
        </label>

        <div className="space-y-3">
          <Field name="webhookUrl" label={t("webhooks.url")} readOnly value={fullUrl} className="font-mono text-xs sm:text-sm" />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void copy("url", fullUrl)}>
              {copied === "url" ? <DIconCheck /> : <DIconCopy />}
              {t(copied === "url" ? "twoFactor.copied" : "twoFactor.copy")}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void rotate({ token: true })}>
              {t("webhooks.rotateUrl")}
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <Field
            name="webhookSecret"
            label={t("webhooks.secret")}
            hint={t("webhooks.secretHint")}
            readOnly
            value={secret ?? secretMask}
            className="font-mono text-xs sm:text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void revealOrHide()}>
              {secret !== null ? <DIconEyeOff /> : <DIconEye />}
              {t(secret !== null ? "webhooks.hideSecret" : "webhooks.showSecret")}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void copySecret()}>
              {copied === "secret" ? <DIconCheck /> : <DIconCopy />}
              {t(copied === "secret" ? "twoFactor.copied" : "twoFactor.copy")}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void rotate({ secret: true })}>
              {t("webhooks.rotateSecret")}
            </Button>
          </div>
        </div>

        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void save(data.enabled, currentBranch);
          }}
          className="space-y-4"
        >
          <Field
            name="branch"
            label={t("webhooks.branch")}
            hint={t("webhooks.branchHint", { branch: app.branch || t("resource.branchDefault") })}
            placeholder={app.branch || "*"}
            value={currentBranch}
            error={fields.branch}
            onChange={(e) => {
              setBranch(e.target.value);
              setSaved(false);
            }}
          />
          <FormError problem={Object.keys(fields).length === 0 ? failure : null} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!dirty || busy}>
              {t("action.save")}
            </Button>
            {saved && (
              <span role="status" className="text-xs text-muted-foreground">
                {t("general.saved")}
              </span>
            )}
          </div>
        </form>
      </SettingsCard>

      <SettingsCard title={t("webhooks.activity")}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div>
            <p className="font-medium">{t("webhooks.lastTrigger")}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {lastWhen ? `${lastWhen}${data.lastEvent ? ` · ${data.lastEvent}` : ""}` : t("webhooks.never")}
            </p>
          </div>
          {statusKey && <StatusBadge text={statusKey} tone={triggerStatusTone[data.lastStatus] ?? "quiet"} />}
        </div>

        <div className="space-y-3 text-sm">
          <p className="font-medium">{t("webhooks.setupTitle")}</p>
          <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
            <li>{t("webhooks.setupGithub")}</li>
            <li>{t("webhooks.setupGitlab")}</li>
          </ul>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2.5">
            <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap text-foreground">
              {curlCommand}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copy("curl", curlCommand)}>
              {copied === "curl" ? <DIconCheck /> : <DIconCopy />}
              {t(copied === "curl" ? "twoFactor.copied" : "twoFactor.copy")}
            </Button>
          </div>
        </div>
      </SettingsCard>
    </>
  );
}
