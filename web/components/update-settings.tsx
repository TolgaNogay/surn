"use client";

import { DIconArrowDashedRotateClockwise, DIconInfo } from "@dokedu/icons/react";
import { useCallback, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { releasePath } from "@/lib/releases";
import { fieldTexts } from "@/lib/text";

const checkCronPlaceholder = "0 * * * *";
const updateCronPlaceholder = "18 0 * * *";

export function UpdateSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.updateSettings(), []));

  const [channel, setChannel] = useState<string | null>(null);
  const [checkFrequency, setCheckFrequency] = useState<string | null>(null);
  const [dockerRegistry, setDockerRegistry] = useState<string | null>(null);
  const [automaticUpdates, setAutomaticUpdates] = useState<string | null>(null);
  const [updateFrequency, setUpdateFrequency] = useState<string | null>(null);

  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const curChannel = channel ?? data.channel;
  const curCheckFreq = checkFrequency ?? data.checkFrequency;
  const curRegistry = dockerRegistry ?? data.dockerRegistry;
  const curAuto = automaticUpdates ?? data.automaticUpdates;
  const curUpdateFreq = updateFrequency ?? data.updateFrequency;

  const dirty =
    curChannel !== data.channel ||
    curCheckFreq !== data.checkFrequency ||
    curRegistry !== data.dockerRegistry ||
    curAuto !== data.automaticUpdates ||
    curUpdateFreq !== data.updateFrequency;

  const fields = fieldTexts(t, failure?.fields);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.saveUpdateSettings({
        channel: curChannel,
        checkFrequency: curCheckFreq,
        dockerRegistry: curRegistry,
        automaticUpdates: curAuto,
        updateFrequency: curUpdateFreq,
      });
      await reload();
      setChannel(null);
      setCheckFrequency(null);
      setDockerRegistry(null);
      setAutomaticUpdates(null);
      setUpdateFrequency(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function checkNow() {
    setFailure(null);
    setSaved(false);
    setChecking(true);
    try {
      await api.checkUpdates();
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <SettingsCard
      title={t("menu.settingsUpdates")}
      action={
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {data.upToDate ? t("updates.upToDate") : t("updates.available", { version: data.latestVersion })}
          </span>
          {!data.upToDate && data.latestVersion && (
            <a href={releasePath(data.releaseId)} className={buttonVariants({ variant: "outline", size: "sm" })}>
              {t("updates.viewUpdate")}
            </a>
          )}
          <Button type="button" variant="outline" size="sm" disabled={checking || busy} onClick={() => void checkNow()}>
            <DIconArrowDashedRotateClockwise className={checking ? "motion-safe:animate-spin" : ""} />
            {t("updates.checkNow")}
          </Button>
        </div>
      }
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-5">
        <div className="space-y-2 sm:w-1/2 sm:pr-2.5">
          <span className="text-sm font-medium">{t("updates.channel")}</span>
          <ChoiceMenu
            label={t("updates.channel")}
            className="flex h-10 w-full"
            value={curChannel}
            options={[
              ["stable", t("updates.channelStable")],
              ["nightly", t("updates.channelNightly")],
            ]}
            onChange={(v) => {
              setChannel(v);
              setSaved(false);
            }}
          />
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-sm">
          <DIconInfo className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="space-y-0.5">
            <p className="font-medium text-primary">{t("updates.nightlyTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("updates.nightlyText")}</p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            name="checkFrequency"
            label={t("updates.checkFrequency")}
            hint={t("updates.checkFrequencyHint")}
            placeholder={checkCronPlaceholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            className="font-mono text-sm"
            error={fields.checkFrequency}
            value={curCheckFreq}
            onChange={(e) => {
              setCheckFrequency(e.target.value);
              setSaved(false);
            }}
          />

          <div className="space-y-2">
            <span className="text-sm font-medium">{t("updates.dockerRegistry")}</span>
            <ChoiceMenu
              label={t("updates.dockerRegistry")}
              className="flex h-10 w-full"
              value={curRegistry}
              options={[
                ["dockerhub", t("updates.registryDockerHub")],
                ["ghcr", t("updates.registryGhcr")],
              ]}
              onChange={(v) => {
                setDockerRegistry(v);
                setSaved(false);
              }}
            />
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium">{t("updates.automaticUpdates")}</span>
            <ChoiceMenu
              label={t("updates.automaticUpdates")}
              className="flex h-10 w-full"
              value={curAuto}
              options={[
                ["enabled", t("adv.enabled")],
                ["disabled", t("adv.disabled")],
              ]}
              onChange={(v) => {
                setAutomaticUpdates(v);
                setSaved(false);
              }}
            />
          </div>

          <Field
            name="updateFrequency"
            label={t("updates.updateFrequency")}
            hint={t("updates.updateFrequencyHint")}
            placeholder={updateCronPlaceholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={curAuto === "disabled"}
            required
            className="font-mono text-sm"
            error={fields.updateFrequency}
            value={curUpdateFreq}
            onChange={(e) => {
              setUpdateFrequency(e.target.value);
              setSaved(false);
            }}
          />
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
