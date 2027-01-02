"use client";

import { DIconCheck, DIconChevronDown, DIconCopy, DIconDownload, DIconExternalLink, DIconGlobe, DIconInfo, DIconLoader, DIconMail, DIconPencil, DIconPlus, DIconRefresh, DIconTrash } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError, type MailOverview } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const QUOTA_OPTIONS = ["100", "250", "1024", "5120", "0"] as const;
const EXAMPLE_MAIL_HOST = "mail.example.com";
const EXAMPLE_WEBMAIL_HOST = "webmail.example.com";
const EXAMPLE_DOMAIN = "example.com";
const EXAMPLE_LOCAL_PART = "info";

function formatMB(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB`;
  return `${mb} MB`;
}

function toBindZone(domain: string, records: MailOverview["domains"][number]["records"]): string {
  const ensureDot = (h: string) => (h.endsWith(".") ? h : `${h}.`);
  const lines = [
    `; Surn Mail DNS records for ${domain}`,
    `$ORIGIN ${ensureDot(domain)}`,
    ...records.map((r) => {
      const host = ensureDot(r.host);
      if (r.type === "MX") return `${host} 300 IN MX ${r.priority ?? 10} ${ensureDot(r.value)}`;
      if (r.type === "TXT") return `${host} 300 IN TXT "${r.value.replace(/"/g, '\\"')}"`;
      return `${host} 300 IN ${r.type} ${r.value}`;
    }),
  ];
  return lines.join("\n") + "\n";
}

function downloadBindZone(domain: string, records: MailOverview["domains"][number]["records"]) {
  const blob = new Blob([toBindZone(domain, records)], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${domain}-dns.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function suggestWebmailDomain(host: string): string {
  const clean = host.trim().toLowerCase().replace(/^mail\./, "");
  return clean ? `webmail.${clean}` : "";
}

function DomainFavicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <DIconGlobe className="size-4 shrink-0 text-primary" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
      alt=""
      width={16}
      height={16}
      className="size-4 shrink-0 rounded-sm object-contain"
      onError={() => setFailed(true)}
    />
  );
}

function generateStrongPassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  const chars = [
    upper[buf[0] % upper.length],
    lower[buf[1] % lower.length],
    digits[buf[2] % digits.length],
    symbols[buf[3] % symbols.length],
  ];
  for (let i = 4; i < length; i++) {
    chars.push(all[buf[i] % all.length]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = buf[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function getPasswordChecks(pw: string) {
  return {
    length: pw.length >= 8,
    hasCase: /[A-Z]/.test(pw) && /[a-z]/.test(pw),
    hasDigit: /\d/.test(pw),
  };
}

function isStrongPassword(pw: string): boolean {
  const c = getPasswordChecks(pw);
  return c.length && c.hasCase && c.hasDigit;
}

export function MailPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.mail(true), []));
  const [hostnameDraft, setHostnameDraft] = useState<string | null>(null);
  const [rcEnabledDraft, setRcEnabledDraft] = useState<boolean | null>(null);
  const [rcDomainDraft, setRcDomainDraft] = useState<string | null>(null);
  const [domainInput, setDomainInput] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [infoDomainId, setInfoDomainId] = useState<number | null>(null);
  const [expandedDns, setExpandedDns] = useState<Record<number, boolean>>({});
  const [isServiceConfigOpen, setServiceConfigOpen] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [creatingBoxDomainId, setCreatingBoxDomainId] = useState<number | null>(null);
  const [editingBox, setEditingBox] = useState<MailOverview["mailboxes"][number] | null>(null);
  const [deletingBox, setDeletingBox] = useState<MailOverview["mailboxes"][number] | null>(null);
  const [deletingDomain, setDeletingDomain] = useState<MailOverview["domains"][number] | null>(null);
  const [domainFilter, setDomainFilter] = useState("all");
  const [mailboxSearch, setMailboxSearch] = useState("");
  const [collapsedBoxDomains, setCollapsedBoxDomains] = useState<Record<string, boolean>>({});
  const [syncing, setSyncing] = useState(false);
  const [syncedNote, setSyncedNote] = useState(false);
  const [cfSyncingId, setCfSyncingId] = useState<number | null>(null);
  const [cfNote, setCfNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installedNote, setInstalledNote] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={4} />;

  async function pushToCloudflare(id: number) {
    setCfSyncingId(id);
    setCfNote(null);
    setFailure(null);
    try {
      const res = await api.syncMailDomainCloudflare(id);
      setCfNote(
        t("mail.cloudflareSynced", {
          created: String(res.created),
          updated: String(res.updated),
        }),
      );
      if (res.verified) {
        setExpandedDns((cur) => {
          const next = { ...cur };
          delete next[id];
          return next;
        });
      }
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setCfSyncingId(null);
    }
  }

  async function syncAll() {
    setSyncing(true);
    setSyncedNote(false);
    setFailure(null);
    try {
      await api.syncMail();
      await reload();
      setSyncedNote(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setSyncing(false);
    }
  }

  const { service, disk, availableDomains, domains, mailboxes, port25Open } = data;
  const hostname = hostnameDraft ?? (service.hostname || (availableDomains[0] ? `mail.${availableDomains[0]}` : ""));
  const rcEnabled = rcEnabledDraft ?? service.roundcubeEnabled;
  const rcDomain = rcDomainDraft ?? service.roundcubeDomain;

  async function copy(key: string, value: string) {
    try {
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Ignore clipboard failures in headless tests.
    }
  }

  async function enableService() {
    setBusy(true);
    setInstalling(true);
    setInstalledNote(false);
    setFailure(null);
    try {
      await api.enableMail({
        hostname: hostname.trim(),
        roundcubeEnabled: rcEnabled,
        roundcubeDomain: rcDomain.trim(),
      });
      window.dispatchEvent(new Event("surn:mail-changed"));
      await reload();
      setServiceConfigOpen(false);
      setInstalledNote(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
      setInstalling(false);
    }
  }

  async function disableService(purge: boolean) {
    if (purge && !confirmPurge) {
      setConfirmPurge(true);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.disableMail(purge);
      window.dispatchEvent(new Event("surn:mail-changed"));
      setServiceConfigOpen(false);
      setInstalledNote(false);
      setConfirmPurge(false);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function addDomain(target?: string) {
    const d = (target ?? domainInput).trim().toLowerCase();
    if (!d) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.createMailDomain(d);
      setDomainInput("");
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function verifyDomain(id: number) {
    setBusy(true);
    setFailure(null);
    try {
      const res = await api.verifyMailDomain(id);
      if (res.verified) {
        setExpandedDns((cur) => {
          const next = { ...cur };
          delete next[id];
          return next;
        });
      }
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  const unaddedDomains = availableDomains.filter((h) => !domains.some((d) => d.domain === h));
  const roundcubeUrl = service.roundcubeDomain
    ? `${service.roundcubeDomain.endsWith(".localhost") ? "http" : "https"}://${service.roundcubeDomain}`
    : "";
  const hasVerifiedDomain = domains.some((d) => d.dnsVerified);

  return (
    <div className="space-y-6">
      <FormError problem={failure} />

      {service.enabled && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-4 py-3 text-xs">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">{`1. ${t("mail.stepServer")} ✓`}</span>
            <p className="mt-0.5 text-muted-foreground">{service.hostname}</p>
          </div>
          <div
            className={`rounded-xl border px-4 py-3 text-xs ${
              hasVerifiedDomain
                ? "border-emerald-500/35 bg-emerald-500/5"
                : "border-border bg-card"
            }`}
          >
            <span className={hasVerifiedDomain ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold"}>
              {`2. ${t("mail.stepDns")}${hasVerifiedDomain ? " ✓" : ""}`}
            </span>
            <p className="mt-0.5 text-muted-foreground">
              {hasVerifiedDomain ? t("mail.dnsOk") : t("mail.stepDnsHint")}
            </p>
          </div>
          <div
            className={`rounded-xl border px-4 py-3 text-xs ${
              mailboxes.length > 0
                ? "border-emerald-500/35 bg-emerald-500/5"
                : "border-border bg-card"
            }`}
          >
            <span className={mailboxes.length > 0 ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold"}>
              {`3. ${t("mail.stepMailbox")}${mailboxes.length > 0 ? " ✓" : ""}`}
            </span>
            <p className="mt-0.5 text-muted-foreground">
              {mailboxes.length > 0 ? t("mail.mailboxCount", { count: mailboxes.length }) : t("mail.stepMailboxHint")}
            </p>
          </div>
        </div>
      )}

      <SettingsCard title={t("mail.serviceTitle")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={
                  service.enabled
                    ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                    : "rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                }
              >
                {t(service.enabled ? "mail.statusActive" : "mail.statusInactive")}
              </span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {t("mail.diskFree", { free: formatMB(disk.freeMb), total: formatMB(disk.totalMb) })}
              </span>
              {service.enabled && (
                <span
                  className={
                    port25Open
                      ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300"
                      : "rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300"
                  }
                >
                  {t(port25Open ? "mail.port25Open" : "mail.port25Closed")}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t(service.enabled ? "mail.serviceHint" : "mail.disabledHint")}</p>
          </div>

          {!service.enabled && !isServiceConfigOpen && (
            <Button type="button" onClick={() => setServiceConfigOpen(true)}>
              <DIconMail className="size-4" />
              {t("mail.openSetup")}
            </Button>
          )}
          {service.enabled && (
            <div className="flex flex-wrap items-center gap-2">
              {service.roundcubeEnabled && roundcubeUrl && (
                <a
                  href={roundcubeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  <DIconExternalLink className="size-3.5" />
                  {t("mail.openRoundcube")}
                </a>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={isServiceConfigOpen}
                onClick={() => setServiceConfigOpen(!isServiceConfigOpen)}
              >
                <DIconChevronDown
                  className={`size-3.5 transition-transform duration-150 motion-reduce:transition-none ${
                    isServiceConfigOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
                {t("mail.serverSettings")}
              </Button>
            </div>
          )}
        </div>

        {isServiceConfigOpen && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                name="hostname"
                label={t("mail.hostname")}
                placeholder={EXAMPLE_MAIL_HOST}
                value={hostname}
                onChange={(e) => {
                  const next = e.target.value;
                  setHostnameDraft(next);
                }}
              />
              <Field
                name="roundcubeDomain"
                label={t("mail.roundcubeDomain")}
                placeholder={suggestWebmailDomain(hostname) || EXAMPLE_WEBMAIL_HOST}
                value={rcDomain}
                disabled={!rcEnabled}
                onChange={(e) => {
                  const next = e.target.value;
                  setRcDomainDraft(next);
                }}
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={rcEnabled}
                onChange={(e) => setRcEnabledDraft(e.target.checked)}
                className="size-4 accent-primary"
              />
              <span>{t("mail.roundcubeToggle")}</span>
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" disabled={busy} onClick={() => void enableService()}>
                {installing ? <DIconLoader className="size-4 animate-spin" /> : <DIconMail className="size-4" />}
                {t(installing ? "mail.installing" : service.enabled ? "mail.apply" : "mail.enable")}
              </Button>
              {service.enabled && (
                <Button type="button" variant="outline" disabled={busy} onClick={() => void disableService(false)}>
                  {t("mail.stop")}
                </Button>
              )}
              {service.enabled && (
                <Button
                  type="button"
                  variant={confirmPurge ? "destructive" : "outline"}
                  disabled={busy}
                  onClick={() => void disableService(true)}
                >
                  <DIconTrash className="size-4" />
                  {t(confirmPurge ? "mail.confirmPurge" : "mail.purge")}
                </Button>
              )}
              {(!service.enabled || confirmPurge) && (
                <Button type="button" variant="ghost" disabled={busy} onClick={() => service.enabled ? setConfirmPurge(false) : setServiceConfigOpen(false)}>
                  {t("action.cancel")}
                </Button>
              )}
            </div>
          </>
        )}

        {installing && (
          <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground">
            <DIconLoader className="size-4 shrink-0 animate-spin text-primary" />
            <span>{t("mail.installingHint")}</span>
          </div>
        )}

        {installedNote && !installing && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
            <DIconCheck className="size-4 shrink-0" />
            <span>{t("mail.installedNote")}</span>
          </div>
        )}
      </SettingsCard>

      {!service.enabled ? isServiceConfigOpen && (
        <SettingsCard title={t("mail.setupGuideTitle")}>
          <ol className="space-y-2.5 text-sm text-muted-foreground">
            <li>{`1. ${t("mail.setupGuide1")}`}</li>
            <li>{`2. ${t("mail.setupGuide2")}`}</li>
            <li>{`3. ${t("mail.setupGuide3")}`}</li>
          </ol>
        </SettingsCard>
      ) : (
        <>

      <SettingsCard title={t("mail.domainsTitle")}>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 sm:min-w-60">
            <Field
              name="mailDomain"
              label={t("mail.domainInput")}
              placeholder={EXAMPLE_DOMAIN}
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
            />
          </div>
          {unaddedDomains.length > 0 && (
            <ChoiceMenu
              label={t("mail.pickRegistered")}
              value=""
              options={unaddedDomains.map((d) => [d, d] as const)}
              onChange={(v) => void addDomain(v)}
            />
          )}
          <Button type="button" size="lg" disabled={busy || !domainInput.trim()} onClick={() => void addDomain()}>
            <DIconPlus className="size-4" />
            {t("mail.addDomain")}
          </Button>
        </div>

        {cfNote && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
            <DIconCheck className="size-4 shrink-0" />
            <span>{cfNote}</span>
          </div>
        )}

        {domains.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("mail.noDomains")}</p>
        ) : (
          <div className="space-y-4">
            {domains.map((dom) => {
              const isExpanded = expandedDns[dom.id] ?? !dom.dnsVerified;
              return (
              <div key={dom.id} className="space-y-3 rounded-xl border bg-background p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedDns((cur) => ({ ...cur, [dom.id]: !isExpanded }))}
                    className="flex items-center gap-2 text-left"
                  >
                    <DIconChevronDown
                      className={`size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
                        isExpanded ? "rotate-0" : "-rotate-90"
                      }`}
                    />
                    <DomainFavicon domain={dom.domain} />
                    <span className="font-semibold">{dom.domain}</span>
                    <span
                      className={
                        dom.dnsVerified
                          ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                          : "rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                      }
                    >
                      {t(dom.dnsVerified ? "mail.dnsOk" : "mail.dnsPending")}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t("mail.cloudflareInfoTitle")}
                      title={t("mail.cloudflareInfoTitle")}
                      onClick={() => {
                        setExpandedDns((cur) => ({ ...cur, [dom.id]: true }));
                        setInfoDomainId((cur) => (cur === dom.id ? null : dom.id));
                      }}
                    >
                      <DIconInfo className="size-4 text-muted-foreground" />
                    </Button>
                    {data.cloudflareConfigured && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy || cfSyncingId === dom.id}
                        onClick={() => void pushToCloudflare(dom.id)}
                      >
                        <DIconGlobe className={`size-3.5 ${cfSyncingId === dom.id ? "animate-spin" : ""}`} />
                        {t("mail.pushCloudflare")}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" onClick={() => downloadBindZone(dom.domain, dom.records)}>
                      <DIconDownload className="size-3.5" />
                      {t("mail.exportBind")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void verifyDomain(dom.id)}>
                      <DIconRefresh className="size-3.5" />
                      {t("mail.verifyDns")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={t("mail.deleteDomain")}
                      title={t("mail.deleteDomain")}
                      onClick={() => setDeletingDomain(dom)}
                    >
                      <DIconTrash className="size-4" />
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <>
                    {infoDomainId === dom.id && (
                      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                        <DIconInfo className="mt-0.5 size-4 shrink-0 text-primary" />
                        <p>{t("mail.cloudflareInfoText")}</p>
                      </div>
                    )}

                    <div className="divide-y rounded-lg border text-xs">
                      {dom.records.map((rec, idx) => {
                        const key = `${dom.id}-${idx}`;
                        return (
                          <div key={key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-muted px-1.5 py-0.5 font-mono font-semibold">{rec.type}</span>
                                <span className="truncate font-mono text-foreground">{rec.host}</span>
                                <span
                                  className={
                                    rec.verified
                                      ? "text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                                      : "text-[11px] text-muted-foreground"
                                  }
                                >
                                  {rec.verified ? "✓" : "•"}
                                </span>
                              </div>
                              <p className="truncate font-mono text-[11px] text-muted-foreground">
                                {rec.priority ? `${rec.priority} ` : ""}
                                {rec.value}
                              </p>
                            </div>
                            <Button type="button" size="sm" variant="ghost" onClick={() => void copy(key, rec.value)}>
                              {copiedKey === key ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
              );
            })}
          </div>
        )}
      </SettingsCard>

      <SettingsCard title={t("mail.mailboxesTitle")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {domains.length > 1 && mailboxes.length > 0 && (
              <ChoiceMenu
                label={t("mail.domainLabel")}
                value={domainFilter}
                options={[
                  ["all", `${t("mail.allDomains")} (${mailboxes.length})`],
                  ...domains.map((d): [string, string] => [
                    d.domain,
                    `${d.domain} (${mailboxes.filter((m) => m.domain === d.domain).length})`,
                  ]),
                ]}
                onChange={setDomainFilter}
              />
            )}
            <p className="text-xs text-muted-foreground">
              {t("mail.roundcubeConnection", { host: service.hostname || "mail.example.com" })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={busy || syncing} onClick={() => void syncAll()}>
              <DIconRefresh className={`size-4 ${syncing ? "animate-spin" : ""}`} />
              {t("mail.sync")}
            </Button>
            <Button type="button" disabled={domains.length === 0} onClick={() => setCreatingBoxDomainId(domains[0]?.id ?? null)}>
              <DIconPlus className="size-4" />
              {t("mail.newMailbox")}
            </Button>
          </div>
        </div>

        {syncedNote && !syncing && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
            <DIconCheck className="size-4 shrink-0" />
            <span>{t("mail.syncedNote")}</span>
          </div>
        )}

        {mailboxes.length > 4 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={mailboxSearch}
              onChange={(e) => setMailboxSearch(e.target.value)}
              placeholder={t("mail.searchMailboxes")}
              className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-w-52"
            />
          </div>
        )}

        {mailboxes.length === 0 ? (
          <EmptyPage icon={DIconMail} title={t("mail.emptyBoxesTitle")} text={t("mail.emptyBoxesText")} />
        ) : (
          <div className="space-y-3">
            {(() => {
              const q = mailboxSearch.trim().toLowerCase();
              const filtered = mailboxes.filter((mb) => {
                if (domainFilter !== "all" && mb.domain !== domainFilter) return false;
                if (q && !mb.email.toLowerCase().includes(q) && !mb.fullName.toLowerCase().includes(q)) return false;
                return true;
              });
              const grouped = new Map<string, MailOverview["mailboxes"]>();
              for (const mb of filtered) {
                const list = grouped.get(mb.domain) ?? [];
                list.push(mb);
                grouped.set(mb.domain, list);
              }
              return Array.from(grouped.entries()).map(([domName, boxes]) => {
                const domObj = domains.find((d) => d.domain === domName);
                const isGroupOpen = !(collapsedBoxDomains[domName] ?? false);
                return (
                  <div key={domName} className="overflow-hidden rounded-xl border bg-background">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-4 py-2.5">
                      <button
                        type="button"
                        aria-expanded={isGroupOpen}
                        onClick={() =>
                          setCollapsedBoxDomains((cur) => ({ ...cur, [domName]: isGroupOpen }))
                        }
                        className="flex items-center gap-2 text-left text-sm"
                      >
                        <DIconChevronDown
                          className={`size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
                            isGroupOpen ? "rotate-0" : "-rotate-90"
                          }`}
                        />
                        <DomainFavicon domain={domName} />
                        <span className="font-semibold">{domName}</span>
                        <span className="rounded-md border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                          {t("mail.mailboxCount", { count: String(boxes.length) })}
                        </span>
                      </button>
                      {domObj && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => setCreatingBoxDomainId(domObj.id)}
                        >
                          <DIconPlus className="size-3" />
                          {t("action.add")}
                        </Button>
                      )}
                    </div>
                    {isGroupOpen && (
                      <div className="divide-y border-t">
                        {boxes.map((mb) => (
                          <div key={mb.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                            <div className="min-w-0">
                              <p className="font-medium">{mb.email}</p>
                              <p className="text-xs text-muted-foreground">{mb.fullName}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              {service.roundcubeEnabled && roundcubeUrl && (
                                <a
                                  href={`${roundcubeUrl}?_user=${encodeURIComponent(mb.email)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={buttonVariants({ size: "sm", variant: "secondary" })}
                                >
                                  <DIconExternalLink className="size-3.5" />
                                  {t("mail.openMailbox")}
                                </a>
                              )}
                              <span className="rounded-md border bg-muted/60 px-2 py-0.5 font-mono text-xs text-muted-foreground">
                                {mb.quotaMb === 0 ? t("mail.quotaUnlimited") : formatMB(mb.quotaMb)}
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-label={t("mail.editMailbox")}
                                title={t("mail.editMailbox")}
                                onClick={() => setEditingBox(mb)}
                              >
                                <DIconPencil className="size-4" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-label={t("mail.deleteMailbox")}
                                title={t("mail.deleteMailbox")}
                                onClick={() => setDeletingBox(mb)}
                              >
                                <DIconTrash className="size-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        )}
      </SettingsCard>
        </>
      )}

      {creatingBoxDomainId !== null && (
        <NewMailboxDialog
          overview={data}
          initialDomainId={creatingBoxDomainId}
          onClose={() => setCreatingBoxDomainId(null)}
          onSaved={async () => {
            setCreatingBoxDomainId(null);
            await reload();
          }}
        />
      )}

      {editingBox && (
        <EditMailboxDialog
          mailbox={editingBox}
          overview={data}
          onClose={() => setEditingBox(null)}
          onSaved={async () => {
            setEditingBox(null);
            await reload();
          }}
        />
      )}

      {deletingDomain && (
        <ConfirmDeleteDialog
          title={t("mail.deleteDomain")}
          target={deletingDomain.domain}
          hint={t("mail.deleteDomainHint")}
          fieldName="domain"
          fieldLabel={t("mail.confirmDomainLabel")}
          onClose={() => setDeletingDomain(null)}
          onConfirm={async (domain, password) => {
            await api.deleteMailDomain(deletingDomain.id, { domain, password });
            setDeletingDomain(null);
            await reload();
          }}
        />
      )}

      {deletingBox && (
        <ConfirmDeleteDialog
          title={t("mail.deleteMailbox")}
          target={deletingBox.email}
          hint={t("mail.deleteMailboxHint")}
          fieldName="email"
          fieldLabel={t("mail.confirmEmailLabel")}
          onClose={() => setDeletingBox(null)}
          onConfirm={async (email, password) => {
            await api.deleteMailMailbox(deletingBox.id, { email, password });
            setDeletingBox(null);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function ConfirmDeleteDialog({
  title,
  target,
  hint,
  fieldName,
  fieldLabel,
  onClose,
  onConfirm,
}: {
  title: string;
  target: string;
  hint: string;
  fieldName: string;
  fieldLabel: string;
  onClose: () => void;
  onConfirm: (value: string, password: string) => Promise<void>;
}) {
  const t = useText();
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const targetMatches = value.trim().toLowerCase() === target.toLowerCase();

  return (
    <FormDialog
      icon={DIconTrash}
      title={title}
      text={`${target} · ${hint}`}
      submitLabel={t("action.confirmDelete")}
      submitVariant="destructive"
      submitDisabled={!targetMatches || password.length === 0}
      onClose={onClose}
      onSubmit={() => onConfirm(value.trim(), password)}
    >
      {(errors) => (
        <>
          <Field
            name={fieldName}
            label={fieldLabel}
            placeholder={target}
            required
            autoFocus
            error={errors[fieldName]}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <PasswordInput
            name="password"
            label={t("login.password")}
            required
            error={errors.password}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}

function MailboxPasswordField({
  value,
  onChange,
  required,
  hint,
  error,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  hint?: string;
  error?: string;
}) {
  const t = useText();
  const [copied, setCopied] = useState(false);
  const checks = getPasswordChecks(value);
  const showChecks = required || value.length > 0;

  async function copyGenerated() {
    if (!value) return;
    try {
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures.
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{t("mail.generatePassword")}</span>
        <div className="flex items-center gap-1.5">
          {value && (
            <Button type="button" size="xs" variant="ghost" onClick={() => void copyGenerated()}>
              {copied ? <DIconCheck className="size-3 text-primary" /> : <DIconCopy className="size-3" />}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onChange(generateStrongPassword())}
          >
            <DIconRefresh className="size-3" />
            {t("mail.generatePassword")}
          </Button>
        </div>
      </div>
      <PasswordInput
        name="password"
        label={t("login.password")}
        required={required}
        hint={hint}
        error={error}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {showChecks && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
          <span className={checks.length ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}>
            {`${checks.length ? "✓" : "•"} ${t("mail.passwordRuleLength")}`}
          </span>
          <span className={checks.hasCase ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}>
            {`${checks.hasCase ? "✓" : "•"} ${t("mail.passwordRuleCase")}`}
          </span>
          <span className={checks.hasDigit ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}>
            {`${checks.hasDigit ? "✓" : "•"} ${t("mail.passwordRuleNumber")}`}
          </span>
        </div>
      )}
    </div>
  );
}

function EditMailboxDialog({
  mailbox,
  overview,
  onClose,
  onSaved,
}: {
  mailbox: MailOverview["mailboxes"][number];
  overview: MailOverview;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [fullName, setFullName] = useState(mailbox.fullName);
  const [password, setPassword] = useState("");
  const [quota, setQuota] = useState<string>(
    QUOTA_OPTIONS.includes(String(mailbox.quotaMb) as (typeof QUOTA_OPTIONS)[number])
      ? String(mailbox.quotaMb)
      : "1024",
  );
  const passwordValid = password === "" || isStrongPassword(password);

  async function submit() {
    await api.updateMailMailbox(mailbox.id, {
      fullName: fullName.trim(),
      password: password || undefined,
      quotaMb: Number(quota),
    });
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconPencil}
      title={t("mail.editMailbox")}
      text={`${mailbox.email} · ${t("mail.diskFree", { free: formatMB(overview.disk.freeMb), total: formatMB(overview.disk.totalMb) })}`}
      submitLabel={t("action.save")}
      submitDisabled={!passwordValid}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="fullName"
            label={t("register.fullName")}
            required
            autoFocus
            error={errors.fullName}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <MailboxPasswordField
            value={password}
            onChange={setPassword}
            hint={t("mail.passwordOptionalHint")}
            error={errors.password}
          />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("mail.quotaLabel")}</label>
            <ChoiceMenu
              label={t("mail.quotaLabel")}
              value={quota}
              options={QUOTA_OPTIONS.map((q) => [
                q,
                q === "0" ? t("mail.quotaUnlimited") : formatMB(Number(q)),
              ] as const)}
              onChange={setQuota}
              className="w-full"
            />
          </div>
        </>
      )}
    </FormDialog>
  );
}

function NewMailboxDialog({
  overview,
  initialDomainId,
  onClose,
  onSaved,
}: {
  overview: MailOverview;
  initialDomainId?: number | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [domainId, setDomainId] = useState(String(initialDomainId ?? overview.domains[0]?.id ?? ""));
  const [localPart, setLocalPart] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [quota, setQuota] = useState<(typeof QUOTA_OPTIONS)[number]>("1024");

  const activeDomain = overview.domains.find((d) => String(d.id) === domainId)?.domain ?? "";

  async function submit() {
    await api.createMailMailbox({
      domainId: Number(domainId),
      localPart: localPart.trim(),
      fullName: fullName.trim(),
      password,
      quotaMb: Number(quota),
    });
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconMail}
      title={t("mail.newMailbox")}
      text={t("mail.diskFree", { free: formatMB(overview.disk.freeMb), total: formatMB(overview.disk.totalMb) })}
      submitLabel={t("action.create")}
      submitDisabled={!isStrongPassword(password)}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("mail.domainLabel")}</label>
            <ChoiceMenu
              label={t("mail.domainLabel")}
              value={domainId}
              options={overview.domains.map((d) => [String(d.id), d.domain] as const)}
              onChange={setDomainId}
              className="w-full"
            />
          </div>
          <Field
            name="localPart"
            label={t("mail.addressLabel")}
            placeholder={EXAMPLE_LOCAL_PART}
            hint={activeDomain ? `${localPart || EXAMPLE_LOCAL_PART}@${activeDomain}` : undefined}
            required
            autoFocus
            error={errors.localPart}
            value={localPart}
            onChange={(e) => setLocalPart(e.target.value)}
          />
          <Field
            name="fullName"
            label={t("register.fullName")}
            required
            error={errors.fullName}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <MailboxPasswordField
            value={password}
            onChange={setPassword}
            required
            error={errors.password}
          />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("mail.quotaLabel")}</label>
            <ChoiceMenu
              label={t("mail.quotaLabel")}
              value={quota}
              options={QUOTA_OPTIONS.map((q) => [
                q,
                q === "0" ? t("mail.quotaUnlimited") : formatMB(Number(q)),
              ] as const)}
              onChange={(v) => setQuota(v as (typeof QUOTA_OPTIONS)[number])}
              className="w-full"
            />
          </div>
        </>
      )}
    </FormDialog>
  );
}
