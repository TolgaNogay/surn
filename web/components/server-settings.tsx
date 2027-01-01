"use client";

import { DIconCheck, DIconCopy, DIconEye, DIconEyeOff, DIconMinus, DIconPlus, DIconServer } from "@dokedu/icons/react";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError, toApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";
import { cn } from "@/lib/utils";

const wildcardPlaceholder = "https://example.com";
const secretMask = "••••••••••••";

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

function formatMemGiB(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

export function ServerSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.serverSettings(), []));

  const [name, setName] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState("");
  const [revealedAddr, setRevealedAddr] = useState<string | null>(null);
  const [showAddr, setShowAddr] = useState(false);
  const [sshUser, setSshUser] = useState<string | null>(null);
  const [sshPort, setSshPort] = useState<number | null>(null);
  const [timeoutSec, setTimeoutSec] = useState<number | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [wildcardDomain, setWildcardDomain] = useState<string | null>(null);

  const [copiedAddr, setCopiedAddr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<"details" | "validate" | null>(null);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [liveDetails, setLiveDetails] = useState<{
    hostname: string;
    os: string;
    arch: string;
    cpus: number;
    dockerReady: boolean;
    memoryUsedBytes: number;
    memoryTotalBytes: number;
  } | null>(null);

  const tzOptions = useMemo(() => availableTimezones(timezone ?? (data?.timezone || "UTC")), [timezone, data?.timezone]);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const cur = {
    name: name ?? data.name,
    description: description ?? data.description,
    sshUser: sshUser ?? data.sshUser,
    sshPort: sshPort ?? data.sshPort,
    timeoutSec: timeoutSec ?? data.timeoutSec,
    timezone: timezone ?? (data.timezone || "UTC"),
    wildcardDomain: wildcardDomain ?? data.wildcardDomain,
  };

  const displayedAddress =
    addressDraft !== "" ? addressDraft : showAddr ? (revealedAddr ?? "") : data.hasAddress ? secretMask : "";

  const dirty =
    cur.name !== data.name ||
    cur.description !== data.description ||
    addressDraft !== "" ||
    cur.sshUser !== data.sshUser ||
    cur.sshPort !== data.sshPort ||
    cur.timeoutSec !== data.timeoutSec ||
    cur.timezone !== data.timezone ||
    cur.wildcardDomain !== data.wildcardDomain;

  const fields = fieldTexts(t, failure?.fields);
  const details = liveDetails ?? data.details ?? null;

  async function toggleAddress() {
    if (addressDraft !== "") {
      setShowAddr((v) => !v);
      return;
    }
    if (showAddr) {
      setShowAddr(false);
      return;
    }
    try {
      if (revealedAddr === null) {
        const res = await api.serverAddress();
        setRevealedAddr(res.address);
      }
      setShowAddr(true);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  async function copyAddress() {
    try {
      let val = addressDraft;
      if (!val) {
        const res = revealedAddr ?? (await api.serverAddress()).address;
        setRevealedAddr(res);
        val = res;
      }
      if (!val) return;
      if (!(await copyToClipboard(val))) throw new Error("copy failed");
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.saveServerSettings({
        name: cur.name,
        description: cur.description,
        address: addressDraft,
        sshUser: cur.sshUser,
        sshPort: cur.sshPort,
        timeoutSec: cur.timeoutSec,
        timezone: cur.timezone,
        wildcardDomain: cur.wildcardDomain,
      });
      await reload();
      setName(null);
      setDescription(null);
      setAddressDraft("");
      setRevealedAddr(null);
      setShowAddr(false);
      setSshUser(null);
      setSshPort(null);
      setTimeoutSec(null);
      setTimezone(null);
      setWildcardDomain(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function runCheck(kind: "details" | "validate") {
    setFailure(null);
    setChecking(kind);
    try {
      const updated = kind === "details" ? await api.fetchServerDetails() : await api.validateServer();
      if (updated.details) {
        setLiveDetails(updated.details);
      }
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setChecking(null);
    }
  }

  return (
    <div className="space-y-6">
      <SettingsCard
        title={t("servers.overviewTitle")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={checking !== null} onClick={() => void runCheck("details")}>
              {t("servers.fetchDetails")}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={checking !== null} onClick={() => void runCheck("validate")}>
              {t("servers.revalidate")}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-muted/40 text-muted-foreground">
              <DIconServer className="size-5" />
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold">{data.name}</p>
              <p className={cn("text-xs", data.reachable ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>
                {data.reachable ? t("servers.reachableText") : t("servers.unreachableText")}
              </p>
            </div>
          </div>

          {details && (
            <div className="grid gap-3 border-t pt-4 text-xs sm:grid-cols-4">
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <div className="text-muted-foreground">{t("servers.detailsOS")}</div>
                <div className="mt-0.5 font-mono font-medium">{`${details.os} / ${details.arch}`}</div>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <div className="text-muted-foreground">{t("servers.detailsCpu")}</div>
                <div className="mt-0.5 font-mono font-medium">{`${details.cpus} vCPU (${details.hostname})`}</div>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <div className="text-muted-foreground">{t("servers.detailsMemory")}</div>
                <div className="mt-0.5 font-mono font-medium">
                  {details.memoryTotalBytes > 0
                    ? `${formatMemGiB(details.memoryUsedBytes)} / ${formatMemGiB(details.memoryTotalBytes)}`
                    : formatMemGiB(details.memoryTotalBytes)}
                </div>
              </div>
              <div className="rounded-lg border bg-muted/20 px-3 py-2">
                <div className="text-muted-foreground">{t("servers.detailsDocker")}</div>
                <div className={cn("mt-0.5 font-medium", details.dockerReady ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
                  {details.dockerReady ? t("servers.dockerUp") : t("servers.dockerDown")}
                </div>
              </div>
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title={t("servers.connectionTitle")}>
        <form onSubmit={(e) => void save(e)} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="name"
              label={t("servers.name")}
              autoComplete="off"
              required
              error={fields.name}
              value={cur.name}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
              }}
            />
            <Field
              name="description"
              label={t("servers.description")}
              autoComplete="off"
              error={fields.description}
              value={cur.description}
              onChange={(e) => {
                setDescription(e.target.value);
                setSaved(false);
              }}
            />
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <Field
              name="address"
              label={t("servers.address")}
              type={showAddr ? "text" : "password"}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="pr-20 font-mono text-sm"
              error={fields.address}
              value={displayedAddress}
              onChange={(e) => {
                setAddressDraft(e.target.value);
                setSaved(false);
              }}
              action={
                <div className="absolute inset-y-0 right-0 flex items-center">
                  <button
                    type="button"
                    aria-label={t(copiedAddr ? "twoFactor.copied" : "twoFactor.copy")}
                    onClick={() => void copyAddress()}
                    className="grid h-full w-9 place-items-center text-muted-foreground outline-none hover:text-foreground"
                  >
                    {copiedAddr ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
                  </button>
                  <button
                    type="button"
                    aria-label={t(showAddr ? "password.hide" : "password.show", { label: t("servers.address") })}
                    onClick={() => void toggleAddress()}
                    className="grid h-full w-9 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground"
                  >
                    {showAddr ? <DIconEyeOff className="size-4" /> : <DIconEye className="size-4" />}
                  </button>
                </div>
              }
            />
            <Field
              name="sshUser"
              label={t("servers.sshUser")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              error={fields.sshUser}
              value={cur.sshUser}
              onChange={(e) => {
                setSshUser(e.target.value);
                setSaved(false);
              }}
            />
            <ServerStepper
              name="sshPort"
              label={t("servers.sshPort")}
              min={1}
              max={65535}
              step={1}
              value={cur.sshPort}
              error={fields.sshPort}
              onChange={(v) => {
                setSshPort(v);
                setSaved(false);
              }}
            />
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <ServerStepper
              name="timeoutSec"
              label={t("servers.timeout")}
              min={1}
              max={300}
              step={1}
              value={cur.timeoutSec}
              error={fields.timeoutSec}
              onChange={(v) => {
                setTimeoutSec(v);
                setSaved(false);
              }}
            />
            <div className="space-y-2">
              <Label htmlFor="server-timezone">{t("servers.timezone")}</Label>
              <ChoiceMenu
                label={t("servers.timezone")}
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
            <Field
              name="wildcardDomain"
              label={t("servers.wildcardDomain")}
              placeholder={wildcardPlaceholder}
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              error={fields.wildcardDomain}
              value={cur.wildcardDomain}
              onChange={(e) => {
                setWildcardDomain(e.target.value);
                setSaved(false);
              }}
            />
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
        </form>
      </SettingsCard>
    </div>
  );
}

function ServerStepper({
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
