"use client";

import { DIconCheck, DIconGlobe, DIconPlus, DIconRefresh, DIconTrash } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PasswordInput } from "@/components/password-input";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

export function CloudflareIntegrationsPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.cloudflareIntegrations(), []));
  const [creating, setCreating] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [testResult, setTestResult] = useState<{ id: number; ok: boolean; error?: string } | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  async function runTest(id: number) {
    setTestingId(id);
    setFailure(null);
    try {
      const res = await api.testCloudflareIntegration(id);
      setTestResult({ id, ok: res.ok, error: res.error });
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setTestingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <FormError problem={failure} />

      <SettingsCard title={t("cloudflare.title")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">{t("cloudflare.hint")}</p>
          <Button type="button" onClick={() => setCreating(true)}>
            <DIconPlus className="size-4" />
            {t("cloudflare.addToken")}
          </Button>
        </div>

        {data.length === 0 ? (
          <EmptyPage icon={DIconGlobe} title={t("cloudflare.emptyTitle")} text={t("cloudflare.emptyText")} />
        ) : (
          <div className="divide-y rounded-xl border">
            {data.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <DIconGlobe className="size-4 text-primary" />
                    <span className="font-medium">{item.name}</span>
                    {testResult?.id === item.id && (
                      <span
                        role="status"
                        className={
                          testResult.ok
                            ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300"
                            : "rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-xs text-destructive"
                        }
                      >
                        {testResult.ok ? t("cloudflare.tokenOk") : t("cloudflare.tokenFailed")}
                      </span>
                    )}
                  </div>
                  {testResult?.id === item.id && !testResult.ok && (
                    <p className="max-w-2xl break-words text-xs text-destructive">
                      {t("cloudflare.tokenFailedHint")}{testResult.error ? ` (${testResult.error})` : ""}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={testingId === item.id}
                    onClick={() => void runTest(item.id)}
                  >
                    <DIconRefresh className={`size-3.5 ${testingId === item.id ? "animate-spin" : ""}`} />
                    {t("cloudflare.test")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await api.deleteCloudflareIntegration(item.id);
                      await reload();
                    }}
                  >
                    <DIconTrash className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      {creating && (
        <NewCloudflareDialog
          onClose={() => setCreating(false)}
          onSaved={async () => {
            setCreating(false);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function NewCloudflareDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const t = useText();
  const [name, setName] = useState("Cloudflare DNS");
  const [token, setToken] = useState("");

  async function submit() {
    await api.createCloudflareIntegration({ name: name.trim(), token: token.trim() });
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconCheck}
      title={t("cloudflare.addToken")}
      text={t("cloudflare.dialogText")}
      submitLabel={t("action.save")}
      submitDisabled={name.trim().length < 2 || token.trim().length < 10}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("cloudflare.nameLabel")}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <PasswordInput
            name="token"
            label={t("cloudflare.tokenLabel")}
            hint={t("cloudflare.tokenHint")}
            required
            error={errors.token}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
