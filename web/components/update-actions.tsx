"use client";

import { DIconArrowDashedRotateClockwise, DIconCheck, DIconClock, DIconShieldCheck } from "@dokedu/icons/react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { FormError } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { api, toApiError, type ApiError, type ReleaseDetails, type UpdateJob } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { DEMO_RELEASE_ID } from "@/lib/releases";
import { useStored } from "@/lib/stored";
import { problemText, type Key } from "@/lib/text";

const phases: Record<UpdateJob["phase"], Key> = {
  queued: "updates.phase.queued", scheduled: "updates.phase.scheduled", downloading: "updates.phase.downloading", verifying: "updates.phase.verifying", backing_up: "updates.phase.backing_up", installing: "updates.phase.installing", restarting: "updates.phase.restarting", completed: "updates.phase.completed", failed: "updates.phase.failed", cancelled: "updates.phase.cancelled",
};
const steps: UpdateJob["phase"][] = ["downloading", "verifying", "backing_up", "installing", "restarting", "completed"];
const widths = ["w-1/6", "w-1/3", "w-1/2", "w-2/3", "w-5/6", "w-full"];
const poll = () => 2_000;
const pending = (job: UpdateJob | null | undefined) => job && !["completed", "failed", "cancelled"].includes(job.phase);

function localTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function UpdateActions({ release }: { release: ReleaseDetails }) {
  const t = useText();
  const { language } = useLanguage();
  const demo = process.env.NODE_ENV === "development" && release.id === DEMO_RELEASE_ID;
  const { data, error, reload } = useLoaded(useCallback(() => demo ? Promise.resolve({ supported: true, currentVersion: process.env.NEXT_PUBLIC_VERSION ?? "0.3.0", job: null }) : api.updateJob(), [demo]), poll);
  const [stored, setStored] = useStored("update-demo-job");
  const demoJob = useMemo<UpdateJob | null>(() => {
    try {
      const value = stored ? JSON.parse(stored) : null;
      return value && value.version === release.version && Object.hasOwn(phases, value.phase) && Number.isFinite(value.scheduledAt) ? value : null;
    } catch { return null; }
  }, [stored, release.version]);
  const job = demo ? demoJob : data?.job;
  const [mode, setMode] = useState<"now" | "later">("now");
  const [when, setWhen] = useState(() => localTime(new Date(Date.now() + 3_600_000)));
  const [bounds] = useState(() => ({ min: localTime(new Date(Date.now() + 120_000)), max: localTime(new Date(Date.now() + 90 * 86_400_000)) }));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [validation, setValidation] = useState("");
  const active = Boolean(pending(job));
  const cancellable = job?.phase === "scheduled" || job?.phase === "queued";
  const running = active && !cancellable;
  const installed = !demo && (release.canUpdate === false || data?.currentVersion === release.version);
  const complete = !active && (installed || (job?.phase === "completed" && job.version === release.version));
  const supported = demo || data?.supported;
  const index = job ? steps.indexOf(job.phase) : -1;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    if (!demo || !demoJob || !pending(demoJob)) return;
    if (demoJob.phase === "scheduled") {
      const timer = setInterval(() => {
        if (demoJob.scheduledAt * 1000 <= Date.now()) setStored(JSON.stringify({ ...demoJob, phase: "queued" }));
      }, 1000);
      return () => clearInterval(timer);
    }
    const phase = demoJob.phase === "queued" ? "downloading" : steps[steps.indexOf(demoJob.phase) + 1];
    if (!phase) return;
    const timer = setTimeout(() => setStored(JSON.stringify({ ...demoJob, phase, finishedAt: phase === "completed" ? Math.floor(Date.now() / 1000) : 0 })), 1100);
    return () => clearTimeout(timer);
  }, [demo, demoJob, setStored]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null); setValidation("");
    let scheduledAt: string | undefined;
    if (!cancellable && mode === "later") {
      const at = new Date(when);
      if (!Number.isFinite(at.getTime()) || at.getTime() < Date.now() + 60_000 || at.getTime() > Date.now() + 90 * 86_400_000) {
        setValidation(t("error.update_schedule_invalid")); return;
      }
      scheduledAt = at.toISOString();
    }
    setBusy(true);
    try {
      if (demo) {
        const next: UpdateJob = cancellable && job ? { ...job, phase: "cancelled", finishedAt: Math.floor(Date.now() / 1000) } : {
          version: release.version, phase: scheduledAt ? "scheduled" : "queued", scheduledAt: scheduledAt ? Math.floor(new Date(scheduledAt).getTime() / 1000) : Math.floor(Date.now() / 1000), startedAt: Math.floor(Date.now() / 1000), finishedAt: 0,
        };
        setStored(JSON.stringify(next));
      } else {
        if (cancellable) await api.cancelUpdate(password);
        else await api.startUpdate(release.id, password, scheduledAt);
        setPassword("");
        await reload();
      }
    } catch (err) { setFailure(toApiError(err)); }
    finally { setBusy(false); }
  }

  return (
    <aside className="space-y-4 lg:sticky lg:top-8" aria-label={t("updates.manage")}>
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="border-b bg-muted/30 p-5">
          <h2 className="text-base font-semibold">{t("updates.manage")}</h2>
          <div className="mt-4 flex items-center justify-between gap-3 font-mono text-sm">
            <span className="text-muted-foreground">{`v${data?.currentVersion ?? process.env.NEXT_PUBLIC_VERSION ?? "—"}`}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-border" />
            <span className="text-primary">{`v${release.version}`}</span>
          </div>
        </div>
        <div className="space-y-5 p-5">
          {demo && <p className="rounded-lg bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-300">{t("updates.demoControls")}</p>}
          {!data && !error && !demo && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
          {!data && error && <Button variant="outline" onClick={() => void reload()}>{t("action.retry")}</Button>}
          {data && !supported && <p className="text-sm leading-6 text-muted-foreground">{t("updates.unsupported")}</p>}
          {installed && <p className="text-sm leading-6 text-primary">{t("updates.alreadyInstalled")}</p>}
          {job && (
            <div className="space-y-3" role="status" aria-live="polite">
              <p className={`flex items-center gap-2 text-sm font-medium ${job.phase === "failed" ? "text-destructive" : "text-primary"}`}>
                {job.phase === "completed" ? <DIconCheck className="size-4" /> : <DIconClock className="size-4" />}
                {t(phases[job.phase])}
              </p>
              {job.version !== release.version && <p className="font-mono text-xs text-muted-foreground">{`v${job.version}`}</p>}
              {job.phase === "scheduled" && <p className="text-sm leading-6 text-muted-foreground">{new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(job.scheduledAt * 1000))}<span className="mt-1 block text-xs">{timezone}</span></p>}
              {index >= 0 && <div role="progressbar" aria-label={t("updates.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((index + 1) / steps.length * 100)} className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500 ${widths[index]}`} /></div>}
              {job.error && <p className="text-sm text-destructive">{problemText(t, { code: `update_${job.error}` })}</p>}
              {job.phase === "restarting" && <p className="text-xs leading-5 text-muted-foreground">{t("updates.reconnecting")}</p>}
            </div>
          )}
          {running && <ol className="space-y-2.5">{steps.slice(0, -1).map((step, i) => <li key={step} className={`flex items-center gap-2 text-xs ${i <= index ? "text-primary" : "text-muted-foreground"}`}>{i < index ? <DIconCheck className="size-3.5" /> : <span aria-hidden="true" className={`size-1.5 rounded-full ${i === index ? "bg-primary" : "bg-border"}`} />}{t(phases[step])}</li>)}</ol>}
          {!complete && !running && (
            <form onSubmit={(event) => void submit(event)} className="space-y-4">
              {!cancellable && <>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                  <Button type="button" size="sm" variant={mode === "now" ? "outline" : "ghost"} aria-pressed={mode === "now"} onClick={() => setMode("now")}>{t("updates.now")}</Button>
                  <Button type="button" size="sm" variant={mode === "later" ? "outline" : "ghost"} aria-pressed={mode === "later"} onClick={() => setMode("later")}><DIconClock />{t("updates.later")}</Button>
                </div>
                {mode === "later" && <DateTimePicker label={t("updates.scheduleAt")} timezone={timezone} value={when} min={bounds.min} max={bounds.max} onChange={setWhen} disabled={!supported || busy} />}
              </>}
              {!demo && (supported || cancellable) && <Field name="update-password" type="password" autoComplete="current-password" label={t("updates.confirmPassword")} value={password} onChange={(event) => setPassword(event.target.value)} required disabled={busy} error={failure?.fields.password ? problemText(t, { code: failure.fields.password }) : undefined} />}
              {validation && <p role="alert" className="text-sm text-destructive">{validation}</p>}
              <FormError problem={failure ?? error ?? null} />
              <Button type="submit" variant={cancellable ? "outline" : "default"} className="w-full" size="lg" disabled={busy || (!supported && !cancellable) || Boolean(error && !data)}>
                {busy ? <DIconArrowDashedRotateClockwise className="motion-safe:animate-spin" /> : cancellable ? <DIconClock /> : <DIconArrowDashedRotateClockwise />}
                {t(cancellable ? "updates.cancelSchedule" : mode === "later" ? "updates.scheduleUpdate" : "updates.startUpdate")}
              </Button>
            </form>
          )}
          {demo && job && !active && <Button variant="ghost" className="w-full" onClick={() => setStored(null)}>{t("updates.resetDemo")}</Button>}
        </div>
      </section>
      <div className="flex gap-2.5 px-1 text-xs leading-5 text-muted-foreground"><DIconShieldCheck className="mt-0.5 size-4 shrink-0" /><p>{t("updates.backupInfo")}</p></div>
    </aside>
  );
}
