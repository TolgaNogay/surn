"use client";

import { useCallback, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

export function ScanningSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.scanningSettings(), []));

  const [blockDeploys, setBlockDeploys] = useState<string | null>(null);
  const [onError, setOnError] = useState<string | null>(null);
  const [countMedium, setCountMedium] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const curBlock = blockDeploys ?? data.blockDeploys;
  const curOnError = onError ?? data.onError;
  const curMedium = countMedium ?? data.countMedium;

  const dirty = curBlock !== data.blockDeploys || curOnError !== data.onError || curMedium !== data.countMedium;
  const fields = fieldTexts(t, failure?.fields);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.saveScanningSettings({
        blockDeploys: curBlock,
        onError: curOnError,
        countMedium: curMedium,
      });
      await reload();
      setBlockDeploys(null);
      setOnError(null);
      setCountMedium(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title={t("scan.rulesTitle")}>
      <form onSubmit={(e) => void submit(e)} className="space-y-5">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="space-y-2">
            <span className="text-sm font-medium">{t("scan.blockDeploys")}</span>
            <ChoiceMenu
              label={t("scan.blockDeploys")}
              className="flex h-10 w-full"
              value={curBlock}
              options={[
                ["off", t("scan.blockOff")],
                ["on", t("scan.blockOn"), t("scan.blockOnHint")],
                ["strict", t("scan.blockStrict"), t("scan.blockStrictHint")],
              ]}
              onChange={(v) => {
                setBlockDeploys(v);
                setSaved(false);
              }}
            />
            {fields.blockDeploys && <p className="text-sm text-destructive">{fields.blockDeploys}</p>}
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium">{t("scan.onError")}</span>
            <ChoiceMenu
              label={t("scan.onError")}
              className="flex h-10 w-full"
              value={curOnError}
              options={[
                ["deploy", t("scan.deployAnyway")],
                ["block", t("scan.blockTheDeploy")],
              ]}
              onChange={(v) => {
                setOnError(v);
                setSaved(false);
              }}
            />
            {fields.onError && <p className="text-sm text-destructive">{fields.onError}</p>}
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium">{t("scan.countMedium")}</span>
            <ChoiceMenu
              label={t("scan.countMedium")}
              className="flex h-10 w-full"
              value={curMedium}
              options={[
                ["yes", t("scan.yes")],
                ["no", t("scan.no")],
              ]}
              onChange={(v) => {
                setCountMedium(v);
                setSaved(false);
              }}
            />
            {fields.countMedium && <p className="text-sm text-destructive">{fields.countMedium}</p>}
          </div>
        </div>

        <FormError problem={Object.keys(fields).length === 0 ? failure : null} />

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!dirty || busy}>
            {t("action.save")}
          </Button>
          {saved && (
            <span role="status" className="text-sm text-muted-foreground">
              {t("general.saved")}
            </span>
          )}
        </div>
      </form>
    </SettingsCard>
  );
}
