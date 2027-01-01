"use client";

import {
  DIconCheck,
  DIconChevronLeft,
  DIconChevronRight,
  DIconCloud,
  DIconCopy,
  DIconDownload,
  DIconEye,
  DIconEyeOff,
  DIconMinus,
  DIconPlus,
  DIconTrash,
} from "@dokedu/icons/react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { copyToClipboard } from "@/lib/clipboard";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { FullBackupPanel } from "@/components/full-backup-panel";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError, toApiError, type BackupExecution, type BackupSettingsData } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const cronPlaceholder = "0 0 * * *";
const s3EndpointPlaceholder = "https://s3.example.com";
const s3RegionPlaceholder = "us-east-1";
const s3BucketPlaceholder = "surn-backups";
const s3PrefixPlaceholder = "panel";
const secretMask = "••••••••••••";
const pageSize = 10;

const fallbackTimezones = [
  "UTC",
  "Europe/Istanbul",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Asia/Seoul",
];

function availableTimezones(current: string): [string, string][] {
  const supported =
    typeof Intl !== "undefined" && "supportedValuesOf" in Intl && typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : fallbackTimezones;
  const set = new Set<string>(["UTC", ...supported]);
  if (current) set.add(current);
  return Array.from(set).map((tz) => [tz, tz]);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2).replace(/\.00$/, "")} ${units[idx]}`;
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

function formatUtcTimestamp(sec: number): string {
  if (!sec) return "—";
  const d = new Date(sec * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} UTC`;
}

export function BackupSettings() {
  const t = useText();
  const { language } = useLanguage();
  const [offset, setOffset] = useState(0);

  const loader = useCallback(() => api.backupSettings(pageSize, offset), [offset]);
  const { data, error, reload } = useLoaded(loader);

  const [frequency, setFrequency] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [timeoutSec, setTimeoutSec] = useState<number | null>(null);
  const [missingAlert, setMissingAlert] = useState<number | null>(null);
  const [s3Enabled, setS3Enabled] = useState<boolean | null>(null);
  const [localKeepCount, setLocalKeepCount] = useState<number | null>(null);
  const [localKeepDays, setLocalKeepDays] = useState<number | null>(null);
  const [localMaxGb, setLocalMaxGb] = useState<number | null>(null);
  const [s3KeepCount, setS3KeepCount] = useState<number | null>(null);
  const [s3KeepDays, setS3KeepDays] = useState<number | null>(null);
  const [s3MaxGb, setS3MaxGb] = useState<number | null>(null);
  const [beforeUpdate, setBeforeUpdate] = useState<boolean | null>(null);

  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [s3Open, setS3Open] = useState(false);

  const tzOptions = useMemo(() => availableTimezones(timezone ?? (data?.timezone || "UTC")), [timezone, data?.timezone]);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={4} />;

  const cur = {
    frequency: frequency ?? data.frequency,
    timezone: timezone ?? (data.timezone || "UTC"),
    timeoutSec: timeoutSec ?? data.timeoutSec,
    missingAlert: missingAlert ?? data.missingAlertAfterSec,
    s3Enabled: s3Enabled ?? data.s3.enabled,
    localKeepCount: localKeepCount ?? data.localRetention.backupsToKeep,
    localKeepDays: localKeepDays ?? data.localRetention.daysToKeep,
    localMaxGb: localMaxGb ?? data.localRetention.maxStorageGb,
    s3KeepCount: s3KeepCount ?? data.s3Retention.backupsToKeep,
    s3KeepDays: s3KeepDays ?? data.s3Retention.daysToKeep,
    s3MaxGb: s3MaxGb ?? data.s3Retention.maxStorageGb,
    beforeUpdate: beforeUpdate ?? data.backupBeforeUpdate,
  };

  const dirty =
    cur.frequency !== data.frequency ||
    cur.timezone !== data.timezone ||
    cur.timeoutSec !== data.timeoutSec ||
    cur.missingAlert !== data.missingAlertAfterSec ||
    cur.s3Enabled !== data.s3.enabled ||
    cur.localKeepCount !== data.localRetention.backupsToKeep ||
    cur.localKeepDays !== data.localRetention.daysToKeep ||
    cur.localMaxGb !== data.localRetention.maxStorageGb ||
    cur.s3KeepCount !== data.s3Retention.backupsToKeep ||
    cur.s3KeepDays !== data.s3Retention.daysToKeep ||
    cur.s3MaxGb !== data.s3Retention.maxStorageGb ||
    cur.beforeUpdate !== data.backupBeforeUpdate;

  const fields = fieldTexts(t, failure?.fields);

  function clearDraft() {
    setFrequency(null);
    setTimezone(null);
    setTimeoutSec(null);
    setMissingAlert(null);
    setS3Enabled(null);
    setLocalKeepCount(null);
    setLocalKeepDays(null);
    setLocalMaxGb(null);
    setS3KeepCount(null);
    setS3KeepDays(null);
    setS3MaxGb(null);
    setBeforeUpdate(null);
  }

  async function persist(enabledOverride?: boolean) {
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.saveBackupSettings({
        enabled: enabledOverride ?? data?.enabled ?? true,
        frequency: cur.frequency,
        timezone: cur.timezone,
        timeoutSec: cur.timeoutSec,
        missingAlertAfterSec: cur.missingAlert,
        s3Enabled: cur.s3Enabled,
        localRetention: {
          backupsToKeep: cur.localKeepCount,
          daysToKeep: cur.localKeepDays,
          maxStorageGb: cur.localMaxGb,
        },
        s3Retention: {
          backupsToKeep: cur.s3KeepCount,
          daysToKeep: cur.s3KeepDays,
          maxStorageGb: cur.s3MaxGb,
        },
        backupBeforeUpdate: cur.beforeUpdate,
      });
      await reload();
      clearDraft();
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitForm(e: FormEvent) {
    e.preventDefault();
    await persist();
  }

  async function triggerBackupNow() {
    setFailure(null);
    setSaved(false);
    setRunning(true);
    try {
      await api.runBackupNow();
      if (offset !== 0) {
        setOffset(0);
      } else {
        await reload();
      }
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setRunning(false);
    }
  }

  async function deleteExecution(id: number) {
    setFailure(null);
    setBusy(true);
    try {
      await api.deleteBackupExecution(id, pageSize, offset);
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function cleanFailed() {
    setFailure(null);
    setBusy(true);
    try {
      await api.cleanFailedBackups(pageSize, offset);
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function cleanDeleted() {
    setFailure(null);
    setBusy(true);
    try {
      await api.cleanDeletedBackups(pageSize, 0);
      if (offset !== 0) {
        setOffset(0);
      } else {
        await reload();
      }
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyText(key: string, text: string) {
    if (!text) return;
    try {
      if (!(await copyToClipboard(text))) throw new Error("copy failed");
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  const total = data.totalExecutions;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + data.executions.length, total);

  return (
    <div className="space-y-6">
      <FullBackupPanel
        onConfigureS3={() => setS3Open(true)}
        s3Configured={data.s3.enabled && data.s3.validated}
      />

      <SettingsCard title={t("backupSettings.instanceTitle")}>
        <div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field name="instanceName" label={t("backupSettings.instanceName")} value={data.instanceName} readOnly />
            <Field name="description" label={t("backupSettings.description")} value={data.description} readOnly />
          </div>
          <Field
            name="instanceUuid"
            label={t("backupSettings.uuid")}
            value={data.instanceUuid}
            readOnly
            className="pr-10 font-mono text-sm"
            action={
              <button
                type="button"
                aria-label={t(copiedId === "uuid" ? "twoFactor.copied" : "twoFactor.copy")}
                onClick={() => void copyText("uuid", data.instanceUuid)}
                className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {copiedId === "uuid" ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
              </button>
            }
          />
          <div className="sm:w-1/2 sm:pr-2.5">
            <Field name="instanceUser" label={t("backupSettings.user")} value={data.user} readOnly />
          </div>
        </div>
      </SettingsCard>

      <form onSubmit={(e) => void onSubmitForm(e)} className="space-y-6">
        <SettingsCard
          title={t("backupSettings.scheduleTitle")}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void persist(!data.enabled)}
              >
                {data.enabled ? t("backupSettings.disableBackup") : t("backupSettings.enableBackup")}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={running || busy} onClick={() => void triggerBackupNow()}>
                {running ? t("backupSettings.backingUp") : t("backupSettings.backupNow")}
              </Button>
            </div>
          }
        >
          <div className="space-y-5">
            <div className="grid gap-5 md:grid-cols-3">
              <Field
                name="frequency"
                label={t("backupSettings.frequency")}
                placeholder={cronPlaceholder}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                error={fields.frequency}
                value={cur.frequency}
                onChange={(e) => {
                  setFrequency(e.target.value);
                  setSaved(false);
                }}
              />
              <div className="space-y-2">
                <Label htmlFor="backup-timezone">{t("backupSettings.timezone")}</Label>
                <ChoiceMenu
                  label={t("backupSettings.timezone")}
                  className="flex h-10 w-full"
                  value={cur.timezone}
                  options={tzOptions}
                  onChange={(v) => {
                    setTimezone(v);
                    setSaved(false);
                  }}
                />
                {fields.timezone && <p className="text-sm text-destructive">{fields.timezone}</p>}
              </div>
              <StepperField
                name="timeoutSec"
                label={t("backupSettings.timeout")}
                min={60}
                max={86400}
                step={60}
                value={cur.timeoutSec}
                error={fields.timeoutSec}
                onChange={(val) => {
                  setTimeoutSec(val);
                  setSaved(false);
                }}
              />
            </div>

            <div className="md:w-1/3 md:pr-3">
              <StepperField
                name="missingAlertAfterSec"
                label={t("backupSettings.missingAlert")}
                min={0}
                max={604800}
                step={60}
                value={cur.missingAlert}
                error={fields.missingAlertAfterSec}
                onChange={(val) => {
                  setMissingAlert(val);
                  setSaved(false);
                }}
              />
            </div>
          </div>
        </SettingsCard>

        <SettingsCard title={t("backupSettings.s3Title")}>
          {!data.s3.endpoint ? (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <DIconCloud className="size-8 text-muted-foreground" />
              <p className="mt-3 text-sm font-medium">{t("backupSettings.noS3Title")}</p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">{t("backupSettings.noS3Text")}</p>
              <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => setS3Open(true)}>
                {t("backupSettings.openS3")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium">{data.s3.bucket}</span>
                  <span
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                      data.s3.validated
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                    )}
                  >
                    {data.s3.validated ? t("backupSettings.s3ReadyBadge") : t("backupSettings.s3PendingBadge")}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{`${data.s3.endpoint} · ${data.s3.region}`}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {data.s3.validated && (
                  <div className="w-48">
                    <ChoiceMenu
                      label={t("backupSettings.s3RemoteUpload")}
                      className="flex h-9 w-full"
                      value={cur.s3Enabled ? "enabled" : "disabled"}
                      options={[
                        ["enabled", t("backupSettings.enabled")],
                        ["disabled", t("backupSettings.disabled")],
                      ]}
                      onChange={(v) => {
                        setS3Enabled(v === "enabled");
                        setSaved(false);
                      }}
                    />
                  </div>
                )}
                <Button type="button" size="sm" variant="outline" onClick={() => setS3Open(true)}>
                  {t("backupSettings.openS3")}
                </Button>
              </div>
            </div>
          )}
        </SettingsCard>

        <SettingsCard title={t("backupSettings.retentionTitle")}>
          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t("backupSettings.localBackups")}</h3>
            <div className="grid gap-5 md:grid-cols-3">
              <StepperField
                name="localBackupsToKeep"
                label={t("backupSettings.backupsToKeep")}
                min={0}
                max={10000}
                step={1}
                value={cur.localKeepCount}
                error={fields.localBackupsToKeep}
                onChange={(val) => {
                  setLocalKeepCount(val);
                  setSaved(false);
                }}
              />
              <StepperField
                name="localDaysToKeep"
                label={t("backupSettings.daysToKeep")}
                min={0}
                max={3650}
                step={1}
                value={cur.localKeepDays}
                error={fields.localDaysToKeep}
                onChange={(val) => {
                  setLocalKeepDays(val);
                  setSaved(false);
                }}
              />
              <StepperField
                name="localMaxStorageGb"
                label={t("backupSettings.maxStorageGb")}
                min={0}
                max={100000}
                step={1}
                value={cur.localMaxGb}
                error={fields.localMaxStorageGb}
                onChange={(val) => {
                  setLocalMaxGb(val);
                  setSaved(false);
                }}
              />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t("backupSettings.s3Backups")}</h3>
            <div className="grid gap-5 md:grid-cols-3">
              <StepperField
                name="s3BackupsToKeep"
                label={t("backupSettings.backupsToKeep")}
                min={0}
                max={10000}
                step={1}
                value={cur.s3KeepCount}
                error={fields.s3BackupsToKeep}
                onChange={(val) => {
                  setS3KeepCount(val);
                  setSaved(false);
                }}
              />
              <StepperField
                name="s3DaysToKeep"
                label={t("backupSettings.daysToKeep")}
                min={0}
                max={3650}
                step={1}
                value={cur.s3KeepDays}
                error={fields.s3DaysToKeep}
                onChange={(val) => {
                  setS3KeepDays(val);
                  setSaved(false);
                }}
              />
              <StepperField
                name="s3MaxStorageGb"
                label={t("backupSettings.maxStorageGb")}
                min={0}
                max={100000}
                step={1}
                value={cur.s3MaxGb}
                error={fields.s3MaxStorageGb}
                onChange={(val) => {
                  setS3MaxGb(val);
                  setSaved(false);
                }}
              />
            </div>
          </div>
        </SettingsCard>

        <SettingsCard title={t("backupSettings.beforeUpdateTitle")}>
          <div className="space-y-4">
            <div className="sm:w-1/2 sm:pr-2.5">
              <div className="space-y-2">
                <Label htmlFor="backup-before-update">{t("backupSettings.databaseBackup")}</Label>
                <ChoiceMenu
                  label={t("backupSettings.databaseBackup")}
                  className="flex h-10 w-full"
                  value={cur.beforeUpdate ? "enabled" : "disabled"}
                  options={[
                    ["enabled", t("backupSettings.enabled")],
                    ["disabled", t("backupSettings.disabled")],
                  ]}
                  onChange={(v) => {
                    setBeforeUpdate(v === "enabled");
                    setSaved(false);
                  }}
                />
              </div>
            </div>

            {Object.keys(fields).length === 0 && <FormError problem={failure} />}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={!dirty || busy}>
                {t("action.save")}
              </Button>
              {saved && (
                <p role="status" className="inline-flex items-center gap-1.5 text-sm text-primary">
                  <DIconCheck className="size-4" />
                  {t("general.saved")}
                </p>
              )}
            </div>
          </div>
        </SettingsCard>
      </form>

      <SettingsCard
        title={t("backupSettings.executionsTitle")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void cleanFailed()}>
              {t("backupSettings.cleanFailed")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => void cleanDeleted()}
            >
              {t("backupSettings.cleanDeleted")}
            </Button>
          </div>
        }
      >
        <div className="overflow-x-auto !p-0">
          {data.executions.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{t("backupSettings.noExecutions")}</p>
          ) : (
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colStatus")}</th>
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colDatabase")}</th>
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colArchive")}</th>
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colTime")}</th>
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colSize")}</th>
                  <th className="px-4 py-3 font-medium">{t("backupSettings.colAvailability")}</th>
                  <th className="px-4 py-3 text-right font-medium">{t("backupSettings.colActions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.executions.map((exec) => (
                  <ExecutionRow
                    key={exec.id}
                    exec={exec}
                    nowSec={data.now}
                    language={language}
                    copied={copiedId === `exec-${exec.id}`}
                    busy={busy}
                    onCopy={() => void copyText(`exec-${exec.id}`, exec.archive)}
                    onDelete={() => void deleteExecution(exec.id)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 !py-3 text-xs text-muted-foreground">
          <span>{t("backupSettings.paginationRange", { start: pageStart, end: pageEnd, total })}</span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("backupSettings.prevPage")}
              disabled={offset <= 0 || busy}
              onClick={() => setOffset((prev) => Math.max(0, prev - pageSize))}
            >
              <DIconChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("backupSettings.nextPage")}
              disabled={offset + data.executions.length >= total || busy}
              onClick={() => setOffset((prev) => prev + pageSize)}
            >
              <DIconChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </SettingsCard>

      {s3Open && (
        <S3StorageDialog
          initial={data.s3}
          onSaved={async () => {
            await reload();
            setS3Open(false);
          }}
          onClose={() => setS3Open(false)}
        />
      )}
    </div>
  );
}

function StepperField({
  name,
  label,
  value,
  min,
  max,
  step,
  error,
  onChange,
}: {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  error?: string;
  onChange: (next: number) => void;
}) {
  const t = useText();
  const noteId = `${name}-note`;

  function clamp(v: number): number {
    if (!Number.isFinite(v)) return min;
    return Math.min(max, Math.max(min, Math.trunc(v)));
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <div className="relative flex items-center">
        <Input
          id={name}
          name={name}
          inputMode="numeric"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? noteId : undefined}
          className="h-10 pr-20 pl-3"
          value={String(value)}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            onChange(Number.isNaN(parsed) ? min : clamp(parsed));
          }}
        />
        <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
          <button
            type="button"
            aria-label={t("backupSettings.decrease", { label })}
            disabled={value <= min}
            onClick={() => onChange(clamp(value - step))}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <DIconMinus className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t("backupSettings.increase", { label })}
            disabled={value >= max}
            onClick={() => onChange(clamp(value + step))}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <DIconPlus className="size-3.5" />
          </button>
        </div>
      </div>
      {error && (
        <p id={noteId} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ExecutionRow({
  exec,
  nowSec,
  language,
  copied,
  busy,
  onCopy,
  onDelete,
}: {
  exec: BackupExecution;
  nowSec: number;
  language: string;
  copied: boolean;
  busy: boolean;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const t = useText();
  const statusColor =
    exec.status === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : exec.status === "failed"
        ? "text-destructive"
        : exec.status === "running"
          ? "text-amber-600 dark:text-amber-400"
          : "text-muted-foreground";
  const dotColor =
    exec.status === "success"
      ? "bg-emerald-500"
      : exec.status === "failed"
        ? "bg-destructive"
        : exec.status === "running"
          ? "bg-amber-500"
          : "bg-muted-foreground/60";
  const statusLabel =
    exec.status === "success"
      ? t("backupSettings.statusSuccess")
      : exec.status === "failed"
        ? t("backupSettings.statusFailed")
        : exec.status === "running"
          ? t("backupSettings.statusRunning")
          : t("backupSettings.statusDeleted");

  return (
    <tr className="transition-colors hover:bg-muted/30">
      <td className="px-4 py-3 whitespace-nowrap">
        <span className={cn("inline-flex items-center gap-2 font-medium", statusColor)}>
          <span className={cn("size-2 rounded-full", dotColor)} />
          {statusLabel}
        </span>
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{exec.databaseName}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5">
          <span className="max-w-xs truncate font-mono text-xs">{exec.archive}</span>
          <button
            type="button"
            aria-label={t(copied ? "twoFactor.copied" : "twoFactor.copy")}
            onClick={onCopy}
            className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {copied ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
          </button>
        </div>
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="text-xs font-medium">{formatUtcTimestamp(exec.startedAt)}</div>
        <div className="text-xs text-muted-foreground">{`${timeAgo(exec.startedAt, nowSec, language)} · ${formatDurationMs(exec.durationMs)}`}</div>
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">{formatBytes(exec.sizeBytes)}</td>
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="flex items-center gap-2.5 text-xs">
          {exec.localAvailable && (
            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <span className="size-2 rounded-full bg-emerald-500" />
              {t("backupSettings.availLocal")}
            </span>
          )}
          {exec.s3Available && (
            <span className="inline-flex items-center gap-1.5 text-primary">
              <span className="size-2 rounded-full bg-primary" />
              {t("backupSettings.availS3")}
            </span>
          )}
          {!exec.localAvailable && !exec.s3Available && (
            <span className="text-muted-foreground">{t("backupSettings.statusDeleted")}</span>
          )}
        </div>
      </td>
      <td className="px-4 py-3 text-right whitespace-nowrap">
        <div className="inline-flex items-center justify-end gap-1">
          {exec.localAvailable && (
            <a
              href={`/api/settings/backup/executions/${exec.id}/download`}
              download={exec.archive}
              aria-label={t("backupSettings.download")}
              className={buttonVariants({ size: "icon-sm", variant: "ghost" })}
            >
              <DIconDownload className="size-4" />
            </a>
          )}
          {exec.status !== "deleted" && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("backupSettings.deleteExecution")}
              disabled={busy}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={onDelete}
            >
              <DIconTrash className="size-4" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function S3StorageDialog({
  initial,
  onSaved,
  onClose,
}: {
  initial: BackupSettingsData["s3"];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useText();
  const [endpoint, setEndpoint] = useState(initial.endpoint);
  const [region, setRegion] = useState(initial.region || s3RegionPlaceholder);
  const [bucket, setBucket] = useState(initial.bucket);
  const [prefix, setPrefix] = useState(initial.prefix);
  const [accessKey, setAccessKey] = useState(initial.accessKey);
  const [secretKey, setSecretKey] = useState("");
  const [forcePathStyle, setForcePathStyle] = useState(initial.forcePathStyle);
  const [shown, setShown] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [storageTargets, setStorageTargets] = useState<{ id: number; name: string; bucket: string }[]>([]);
  const [selectedStorageId, setSelectedStorageId] = useState("");
  const [applyingStorage, setApplyingStorage] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .storageIntegrations()
      .then((list) => {
        if (active && Array.isArray(list)) {
          setStorageTargets(list.map((s) => ({ id: s.id, name: s.name, bucket: s.bucket })));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function applyStorageTarget() {
    if (!selectedStorageId) return;
    setApplyingStorage(true);
    try {
      await api.applyStorageToBackup(Number(selectedStorageId));
      await onSaved();
    } finally {
      setApplyingStorage(false);
    }
  }

  const displayedSecret = secretKey !== "" ? secretKey : shown ? (revealed ?? "") : initial.hasSecretKey ? secretMask : "";

  async function revealSecret() {
    if (secretKey !== "") {
      setShown((v) => !v);
      return;
    }
    if (shown) {
      setShown(false);
      return;
    }
    if (revealed === null && initial.hasSecretKey) {
      const res = await api.backupS3Secret();
      setRevealed(res.secret);
    }
    setShown(true);
  }

  async function copySecret() {
    let val = secretKey;
    if (!val && initial.hasSecretKey) {
      const res = revealed ?? (await api.backupS3Secret()).secret;
      setRevealed(res);
      val = res;
    }
    if (!val) return;
    if (!(await copyToClipboard(val))) throw new Error("copy failed");
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function saveAndValidate() {
    await api.saveBackupS3({
      enabled: initial.enabled,
      endpoint,
      region,
      bucket,
      prefix,
      accessKey,
      secretKey,
      forcePathStyle,
    });
    await api.validateBackupS3();
    await onSaved();
  }

  return (
    <FormDialog
      wide
      icon={DIconCloud}
      title={t("backupSettings.s3Title")}
      text={t("backupSettings.noS3Text")}
      submitLabel={t("backupSettings.s3SaveAndValidate")}
      onSubmit={saveAndValidate}
      onClose={onClose}
    >
      {(errors) => (
        <div className="space-y-4">
          {storageTargets.length > 0 && (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">{t("backupSettings.fromStorage")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <ChoiceMenu
                  label={t("backupSettings.fromStorage")}
                  value={selectedStorageId}
                  onChange={setSelectedStorageId}
                  options={[
                    ["", t("backupSettings.chooseStorage")],
                    ...storageTargets.map((s) => [String(s.id), `${s.name} (${s.bucket})`] as [string, string]),
                  ]}
                  className="min-w-0 flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={!selectedStorageId || applyingStorage}
                  onClick={() => void applyStorageTarget()}
                >
                  {t("backupSettings.applyStorage")}
                </Button>
              </div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="endpoint"
              label={t("backupSettings.s3Endpoint")}
              placeholder={s3EndpointPlaceholder}
              autoCapitalize="none"
              spellCheck={false}
              required
              error={errors.endpoint}
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
            <Field
              name="region"
              label={t("backupSettings.s3Region")}
              placeholder={s3RegionPlaceholder}
              autoCapitalize="none"
              spellCheck={false}
              value={region}
              onChange={(e) => setRegion(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="bucket"
              label={t("backupSettings.s3Bucket")}
              placeholder={s3BucketPlaceholder}
              autoCapitalize="none"
              spellCheck={false}
              required
              error={errors.bucket}
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
            />
            <Field
              name="prefix"
              label={t("backupSettings.s3Prefix")}
              placeholder={s3PrefixPlaceholder}
              autoCapitalize="none"
              spellCheck={false}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="accessKey"
              label={t("backupSettings.s3AccessKey")}
              autoCapitalize="none"
              spellCheck={false}
              required
              error={errors.accessKey}
              value={accessKey}
              onChange={(e) => setAccessKey(e.target.value)}
            />
            <Field
              name="secretKey"
              label={t("backupSettings.s3SecretKey")}
              type={shown ? "text" : "password"}
              required={!initial.hasSecretKey}
              error={errors.secretKey}
              className="pr-20"
              value={displayedSecret}
              onChange={(e) => setSecretKey(e.target.value)}
              action={
                <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={t(copied ? "twoFactor.copied" : "twoFactor.copy")}
                    disabled={!secretKey && !initial.hasSecretKey}
                    onClick={() => void copySecret()}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    {copied ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
                  </button>
                  <button
                    type="button"
                    aria-label={t(shown ? "password.hide" : "password.show", { label: t("backupSettings.s3SecretKey") })}
                    disabled={!secretKey && !initial.hasSecretKey}
                    onClick={() => void revealSecret()}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    {shown ? <DIconEyeOff className="size-4" /> : <DIconEye className="size-4" />}
                  </button>
                </div>
              }
            />
          </div>
          <div className="space-y-2 sm:w-1/2 sm:pr-2">
            <Label htmlFor="s3-style">{t("backupSettings.s3Addressing")}</Label>
            <ChoiceMenu
              label={t("backupSettings.s3Addressing")}
              className="flex h-10 w-full"
              value={forcePathStyle ? "path" : "vhost"}
              options={[
                ["path", t("backupSettings.s3PathStyle")],
                ["vhost", t("backupSettings.s3VirtualHosted")],
              ]}
              onChange={(v) => setForcePathStyle(v === "path")}
            />
          </div>
        </div>
      )}
    </FormDialog>
  );
}
