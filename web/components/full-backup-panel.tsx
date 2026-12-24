"use client";

import {
  DIconCheck,
  DIconChevronLeft,
  DIconChevronRight,
  DIconCloud,
  DIconDownload,
  DIconEye,
  DIconPlus,
  DIconTrash,
} from "@dokedu/icons/react";
import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  api,
  toApiError,
  type ApiError,
  type FullBackupExecution,
  type FullBackupInspectResult,
  type FullBackupManifest,
  type FullBackupRestoreResult,
} from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const fullPageSize = 5;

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

function parseManifest(raw: string): FullBackupManifest | null {
  if (!raw || raw === "{}") return null;
  try {
    return JSON.parse(raw) as FullBackupManifest;
  } catch {
    return null;
  }
}

export function FullBackupPanel() {
  const t = useText();
  const { language } = useLanguage();
  const [offset, setOffset] = useState(0);
  const loader = useCallback(() => api.fullBackups(fullPageSize, offset), [offset]);
  const { data, reload } = useLoaded(loader);

  const [includeDb, setIncludeDb] = useState(true);
  const [includeSecrets, setIncludeSecrets] = useState(true);
  const [includeMail, setIncludeMail] = useState(true);
  const [includeVolumes, setIncludeVolumes] = useState(true);
  const [uploadToS3, setUploadToS3] = useState(false);

  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [inspectResult, setInspectResult] = useState<FullBackupInspectResult | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<{
    id?: number;
    file?: File;
    manifest: FullBackupManifest;
  } | null>(null);
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [restoreDone, setRestoreDone] = useState<FullBackupRestoreResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!data) {
    return null;
  }

  async function runFullBackup() {
    setFailure(null);
    setRestoreDone(null);
    setRunning(true);
    try {
      await api.runFullBackup({
        includeDb,
        includeSecrets,
        includeMail,
        includeVolumes,
        uploadToS3: uploadToS3 && Boolean(data?.s3Ready),
      });
      setOffset(0);
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setRunning(false);
    }
  }

  async function inspectExecution(exec: FullBackupExecution) {
    setFailure(null);
    setBusyId(exec.id);
    try {
      const res = await api.inspectFullBackup(exec.id);
      setInspectResult(res);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function openRestoreFromExecution(exec: FullBackupExecution) {
    setFailure(null);
    setBusyId(exec.id);
    try {
      const res = await api.inspectFullBackup(exec.id);
      setRestoreTarget({ id: exec.id, manifest: res.manifest });
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleArchiveUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFailure(null);
    setRunning(true);
    try {
      const res = await api.inspectUploadedFullBackup(file);
      setRestoreTarget({ file, manifest: res.manifest });
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setRunning(false);
    }
  }

  async function deleteExecution(id: number) {
    setFailure(null);
    setBusyId(id);
    try {
      await api.deleteFullBackup(id);
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  const total = data.totalExecutions;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + data.executions.length, total);
  const noneSelected = !includeDb && !includeSecrets && !includeMail && !includeVolumes;

  return (
    <SettingsCard
      title={t("fullBackup.title")}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".tar.gz,.tgz,application/gzip"
            className="hidden"
            onChange={(e) => void handleArchiveUpload(e)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            {t("fullBackup.uploadRestore")}
          </Button>
          <Button
            type="button"
            disabled={running || noneSelected}
            onClick={() => void runFullBackup()}
          >
            <DIconPlus className="size-4" />
            {running ? t("fullBackup.running") : t("fullBackup.runNow")}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-muted-foreground">{t("fullBackup.description")}</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <SummaryPill label={t("fullBackup.statProjects")} value={data.summary.projects} />
          <SummaryPill label={t("fullBackup.statApps")} value={data.summary.apps} />
          <SummaryPill label={t("fullBackup.statDomains")} value={data.summary.domains} />
          <SummaryPill label={t("fullBackup.statMailDomains")} value={data.summary.mailDomains} />
          <SummaryPill label={t("fullBackup.statMailboxes")} value={data.summary.mailboxes} />
          <SummaryPill label={t("fullBackup.statVolumes")} value={data.summary.volumes} />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">{t("fullBackup.scopesTitle")}</p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <ScopeCheckbox
              checked={includeDb}
              onChange={setIncludeDb}
              title={t("fullBackup.scopeDb")}
              hint={t("fullBackup.scopeDbHint")}
            />
            <ScopeCheckbox
              checked={includeSecrets}
              onChange={setIncludeSecrets}
              title={t("fullBackup.scopeSecrets")}
              hint={t("fullBackup.scopeSecretsHint")}
            />
            <ScopeCheckbox
              checked={includeMail}
              onChange={setIncludeMail}
              title={t("fullBackup.scopeMail")}
              hint={t("fullBackup.scopeMailHint")}
            />
            <ScopeCheckbox
              checked={includeVolumes}
              onChange={setIncludeVolumes}
              title={t("fullBackup.scopeVolumes")}
              hint={t("fullBackup.scopeVolumesHint")}
            />
            <ScopeCheckbox
              checked={uploadToS3 && data.s3Ready}
              disabled={!data.s3Ready}
              onChange={setUploadToS3}
              title={t("fullBackup.scopeS3")}
              hint={data.s3Ready ? t("fullBackup.scopeS3Hint") : t("fullBackup.scopeS3Unavailable")}
            />
          </div>
        </div>

        {restoreDone && (
          <div role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-primary">
            <p className="font-medium">{t("fullBackup.restoreCompleted")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("fullBackup.restoreSafetyNote", {
                archive: restoreDone.safetyBackup.archive,
                count: String(restoreDone.restoredEntries),
              })}
            </p>
          </div>
        )}

        <FormError problem={failure} />

        {data.executions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("fullBackup.noBackups")}</p>
        ) : (
          <div className="space-y-2.5">
            {data.executions.map((exec) => {
              const manifest = parseManifest(exec.manifestJson);
              const busy = busyId === exec.id;
              return (
                <div
                  key={exec.id}
                  className="flex flex-col gap-3 rounded-lg border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                          exec.status === "success"
                            ? "bg-primary/10 text-primary"
                            : exec.status === "failed"
                              ? "bg-destructive/10 text-destructive"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {exec.status === "success"
                          ? t("backupSettings.statusSuccess")
                          : exec.status === "failed"
                            ? t("backupSettings.statusFailed")
                            : t("backupSettings.statusRunning")}
                      </span>
                      <span className="truncate font-mono text-sm font-medium">{exec.archive}</span>
                      <span className="text-xs text-muted-foreground">{timeAgo(exec.startedAt, nowSec, language)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{formatBytes(exec.sizeBytes)}</span>
                      <span>·</span>
                      <span>{formatDurationMs(exec.durationMs)}</span>
                      {exec.includeDb && <ScopeTag label={t("fullBackup.tagDb")} />}
                      {exec.includeSecrets && <ScopeTag label={t("fullBackup.tagSecrets")} />}
                      {exec.includeMail && <ScopeTag label={t("fullBackup.tagMail")} />}
                      {exec.includeVolumes && <ScopeTag label={t("fullBackup.tagVolumes")} />}
                      {exec.s3Available && (
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                          <DIconCloud className="size-3" />
                          {t("fullBackup.tagS3")}
                        </span>
                      )}
                      {manifest && (
                        <span>
                          · {t("fullBackup.entriesCount", { count: String(manifest.entries.length) })}
                        </span>
                      )}
                    </div>
                    {exec.errorMessage && <p className="text-xs text-destructive">{exec.errorMessage}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {exec.localAvailable && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void inspectExecution(exec)}
                        >
                          <DIconEye className="size-3.5" />
                          {t("fullBackup.inspect")}
                        </Button>
                        <a
                          href={`/api/settings/backup/full/${exec.id}/download`}
                          className={buttonVariants({ size: "sm", variant: "outline" })}
                        >
                          <DIconDownload className="size-3.5" />
                          {t("fullBackup.download")}
                        </a>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void openRestoreFromExecution(exec)}
                        >
                          {t("fullBackup.restore")}
                        </Button>
                      </>
                    )}
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("backupSettings.deleteExecution")}
                      disabled={busy}
                      onClick={() => void deleteExecution(exec.id)}
                    >
                      <DIconTrash className="size-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              );
            })}

            {total > fullPageSize && (
              <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                <span>{t("backupSettings.paginationRange", { start: pageStart, end: pageEnd, total })}</span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    disabled={offset === 0}
                    onClick={() => setOffset((prev) => Math.max(0, prev - fullPageSize))}
                  >
                    <DIconChevronLeft className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    disabled={offset + fullPageSize >= total}
                    onClick={() => setOffset((prev) => prev + fullPageSize)}
                  >
                    <DIconChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {inspectResult && (
        <InspectDialog result={inspectResult} onClose={() => setInspectResult(null)} />
      )}

      {restoreTarget && (
        <RestoreDialog
          target={restoreTarget}
          onRestored={async (res) => {
            setRestoreTarget(null);
            setRestoreDone(res);
            await reload();
          }}
          onClose={() => setRestoreTarget(null)}
        />
      )}
    </SettingsCard>
  );
}

function SummaryPill({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-base font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ScopeTag({ label }: { label: string }) {
  return <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">{label}</span>;
}

function ScopeCheckbox({
  checked,
  disabled,
  onChange,
  title,
  hint,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  title: string;
  hint: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors",
        checked ? "border-primary/40 bg-primary/5" : "bg-card hover:bg-muted/30",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4 rounded border-input accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 space-y-0.5">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

function InspectDialog({
  result,
  onClose,
}: {
  result: FullBackupInspectResult;
  onClose: () => void;
}) {
  const t = useText();
  return (
    <FormDialog
      wide
      icon={DIconEye}
      title={t("fullBackup.inspectTitle")}
      text={t("fullBackup.inspectText")}
      submitLabel={t("action.close")}
      onSubmit={async () => onClose()}
      onClose={onClose}
    >
      {() => (
        <div className="space-y-4">
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg border p-3 text-sm",
              result.valid ? "border-primary/30 bg-primary/5 text-primary" : "border-destructive/30 bg-destructive/5 text-destructive",
            )}
          >
            <DIconCheck className="size-4 shrink-0" />
            <span>{result.valid ? t("fullBackup.checksumValid") : t("fullBackup.checksumInvalid")}</span>
          </div>
          <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <span>{t("fullBackup.archiveSize", { size: formatBytes(result.archiveSize) })}</span>
            <span>{t("fullBackup.instanceUuid", { uuid: result.manifest.instanceUuid })}</span>
          </div>
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {result.manifest.entries.map((entry) => (
              <div key={entry.path} className="rounded-md border bg-muted/20 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{entry.label}</span>
                  <span className="text-muted-foreground">{formatBytes(entry.sizeBytes)}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{entry.path}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{entry.sha256}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </FormDialog>
  );
}

function RestoreDialog({
  target,
  onRestored,
  onClose,
}: {
  target: { id?: number; file?: File; manifest: FullBackupManifest };
  onRestored: (res: FullBackupRestoreResult) => Promise<void>;
  onClose: () => void;
}) {
  const t = useText();
  const hasDb = target.manifest.entries.some((e) => e.kind === "db");
  const hasSecrets = target.manifest.entries.some((e) => e.kind === "secret");
  const hasMail = target.manifest.entries.some((e) => e.kind === "mail");
  const hasVolumes = target.manifest.entries.some((e) => e.kind === "volume");

  const [restoreDb, setRestoreDb] = useState(hasDb);
  const [restoreSecrets, setRestoreSecrets] = useState(hasSecrets);
  const [restoreMail, setRestoreMail] = useState(hasMail);
  const [restoreVolumes, setRestoreVolumes] = useState(hasVolumes);
  const [password, setPassword] = useState("");

  async function submitRestore() {
    const input = {
      password,
      restoreDb,
      restoreSecrets,
      restoreMail,
      restoreVolumes,
    };
    const res = target.file
      ? await api.restoreUploadedFullBackup(target.file, input)
      : await api.restoreFullBackup(target.id!, input);
    await onRestored(res);
  }

  return (
    <FormDialog
      wide
      icon={DIconCloud}
      title={t("fullBackup.restoreTitle")}
      text={t("fullBackup.restoreWarning")}
      submitLabel={t("fullBackup.confirmRestore")}
      onSubmit={submitRestore}
      onClose={onClose}
    >
      {(errors) => (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {hasDb && (
              <ScopeCheckbox
                checked={restoreDb}
                onChange={setRestoreDb}
                title={t("fullBackup.scopeDb")}
                hint={t("fullBackup.scopeDbHint")}
              />
            )}
            {hasSecrets && (
              <ScopeCheckbox
                checked={restoreSecrets}
                onChange={setRestoreSecrets}
                title={t("fullBackup.scopeSecrets")}
                hint={t("fullBackup.scopeSecretsHint")}
              />
            )}
            {hasMail && (
              <ScopeCheckbox
                checked={restoreMail}
                onChange={setRestoreMail}
                title={t("fullBackup.scopeMail")}
                hint={t("fullBackup.scopeMailHint")}
              />
            )}
            {hasVolumes && (
              <ScopeCheckbox
                checked={restoreVolumes}
                onChange={setRestoreVolumes}
                title={t("fullBackup.scopeVolumes")}
                hint={t("fullBackup.scopeVolumesHint")}
              />
            )}
          </div>
          <Field
            name="password"
            type="password"
            label={t("fullBackup.passwordLabel")}
            autoComplete="current-password"
            required
            error={errors.password}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      )}
    </FormDialog>
  );
}
