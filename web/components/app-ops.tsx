"use client";

import { DIconHardDrive, DIconPlus } from "@dokedu/icons/react";
import { useCallback, useState, type FormEvent } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

export function Storage() {
  const t = useText();
  const { app } = useApp();
  const { data, error, reload } = useLoaded(useCallback(() => api.volumes(app.id), [app.id]));
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  async function remove(id: number) {
    if (asking !== id) {
      setAsking(id);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.deleteVolume(app.id, id);
      setAsking(undefined);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SettingsCard title={t("section.storage")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{t("storage.text")}</p>
          <Button onClick={() => setAdding(true)}>
            <DIconPlus />
            {t("storage.add")}
          </Button>
        </div>

        <FormError problem={failure} />

        {data.length === 0 ? (
          <EmptyPage icon={DIconHardDrive} title={t("storage.emptyTitle")} text={t("storage.emptyText")} />
        ) : (
          <div className="divide-y !p-0">
            {data.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium">{v.name}</p>
                  <p className="font-mono text-xs break-all text-muted-foreground">{v.mountPath}</p>
                </div>
                <div className="flex items-center gap-2">
                  {asking === v.id && (
                    <Button variant="outline" disabled={busy} onClick={() => setAsking(undefined)}>
                      {t("action.cancel")}
                    </Button>
                  )}
                  <Button variant="destructive" disabled={busy} onClick={() => void remove(v.id)}>
                    {t(asking === v.id ? "action.confirmDelete" : "storage.remove")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      {adding && (
        <AddVolumeDialog
          appId={app.id}
          onClose={() => setAdding(false)}
          onAdded={async () => {
            setAdding(false);
            await reload();
          }}
        />
      )}
    </>
  );
}

function AddVolumeDialog({ appId, onClose, onAdded }: { appId: number; onClose: () => void; onAdded: () => Promise<void> }) {
  const t = useText();
  const [name, setName] = useState("");
  const [mountPath, setMountPath] = useState("");

  async function submit() {
    await api.addVolume(appId, name, mountPath);
    await onAdded();
  }

  return (
    <FormDialog
      icon={DIconHardDrive}
      title={t("storage.add")}
      text={t("storage.addText")}
      submitLabel={t("action.add")}
      onSubmit={submit}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("storage.name")}
            placeholder="uploads"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="mountPath"
            label={t("storage.mountPath")}
            placeholder={mountPlaceholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            error={errors.mountPath}
            value={mountPath}
            onChange={(e) => setMountPath(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}

const mountPlaceholder = "/app/uploads";
const healthPlaceholder = "/api/health";

export function Health() {
  const t = useText();
  const { app, reload } = useApp();
  const initialPath = app.healthPath ?? "/";
  const initialTimeout = String(app.healthTimeout ?? 60);
  const initialMode = app.healthMode ?? "http";
  const [path, setPath] = useState<string | null>(null);
  const [timeout, setTimeoutVal] = useState<string | null>(null);
  const [mode, setMode] = useState<"http" | "tcp" | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const currentPath = path ?? initialPath;
  const currentTimeout = timeout ?? initialTimeout;
  const currentMode = mode ?? initialMode;
  const dirty = currentPath !== initialPath || currentTimeout !== initialTimeout || currentMode !== initialMode;
  const fields = fieldTexts(t, failure?.fields);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    const num = /^\d{1,5}$/.test(currentTimeout.trim()) ? Number(currentTimeout) : -1;
    try {
      await api.updateHealth(app.id, currentPath, num, currentMode !== initialMode ? currentMode : undefined);
      await reload();
      setPath(null);
      setTimeoutVal(null);
      setMode(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title={t("section.health")}>
      <form onSubmit={submit} className="space-y-5">
        <div className="space-y-1.5 text-sm">
          <span className="font-medium">{t("resource.healthMode")}</span>
          <ChoiceMenu
            label={t("resource.healthMode")}
            className="flex h-10 w-full"
            value={currentMode}
            options={[
              ["http", t("resource.healthHttp")],
              ["tcp", t("resource.healthTcp")],
            ]}
            onChange={(v) => {
              setMode(v === "tcp" ? "tcp" : "http");
              setSaved(false);
            }}
          />
        </div>
        {currentMode !== "tcp" && (
          <Field
            name="healthPath"
            label={t("health.path")}
            hint={t("health.pathHint")}
            placeholder={healthPlaceholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={fields.healthPath}
            value={currentPath}
            onChange={(e) => {
              setPath(e.target.value);
              setSaved(false);
            }}
          />
        )}
        <Field
          name="healthTimeout"
          label={t("health.timeout")}
          hint={t("health.timeoutHint")}
          inputMode="numeric"
          error={fields.healthTimeout}
          value={currentTimeout}
          onChange={(e) => {
            setTimeoutVal(e.target.value);
            setSaved(false);
          }}
        />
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

export function Limits() {
  const t = useText();
  const { app, reload } = useApp();
  const initialMem = String(app.memoryMb ?? 0);
  const initialCPUs = String(app.cpus ?? 0);
  const initialPids = String(app.pidsLimit ?? 0);

  const [mem, setMem] = useState<string | null>(null);
  const [cpus, setCpus] = useState<string | null>(null);
  const [pids, setPids] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const curMem = mem ?? initialMem;
  const curCPUs = cpus ?? initialCPUs;
  const curPids = pids ?? initialPids;
  const dirty = curMem !== initialMem || curCPUs !== initialCPUs || curPids !== initialPids;
  const fields = fieldTexts(t, failure?.fields);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.updateLimits(app.id, {
        memoryMb: /^\d{1,6}$/.test(curMem.trim()) ? Number(curMem) : -1,
        cpus: /^\d+(\.\d+)?$/.test(curCPUs.trim()) ? Number(curCPUs) : -1,
        pidsLimit: /^\d{1,6}$/.test(curPids.trim()) ? Number(curPids) : -1,
      });
      await reload();
      setMem(null);
      setCpus(null);
      setPids(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard title={t("section.limits")}>
      <form onSubmit={submit} className="space-y-5">
        <Field
          name="memoryMb"
          label={t("limits.memory")}
          hint={t("limits.memoryHint")}
          inputMode="numeric"
          error={fields.memoryMb}
          value={curMem}
          onChange={(e) => {
            setMem(e.target.value);
            setSaved(false);
          }}
        />
        <Field
          name="cpus"
          label={t("limits.cpus")}
          hint={t("limits.cpusHint")}
          inputMode="decimal"
          error={fields.cpus}
          value={curCPUs}
          onChange={(e) => {
            setCpus(e.target.value);
            setSaved(false);
          }}
        />
        <Field
          name="pidsLimit"
          label={t("limits.pids")}
          hint={t("limits.pidsHint")}
          inputMode="numeric"
          error={fields.pidsLimit}
          value={curPids}
          onChange={(e) => {
            setPids(e.target.value);
            setSaved(false);
          }}
        />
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
