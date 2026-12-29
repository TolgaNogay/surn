"use client";

import { ChoiceMenu } from "@/components/ui/choice-menu";

import { Menu } from "@base-ui/react/menu";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { DIconCheck, DIconChevronUpDown, DIconCopy, DIconGlobe, DIconPlus } from "@dokedu/icons/react";
import { useEffect, useState } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { RichText } from "@/components/rich-text";
import { SearchInput } from "@/components/search-input";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type DnsCheckRecord, type DnsCheckResult, type DomainRecord } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { cn } from "@/lib/utils";

const blank: DomainRecord = { host: "", path: "", http: false, port: 0, redirect: false, noIndex: false, permanent: false };

export function Domain() {
  const { app, run, busy, reload } = useApp();
  const t = useText();
  const rows = app.domains ?? [];
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<number>();
  const [dns, setDns] = useState<Record<string, string[] | null>>({});
  const [dnsChecks, setDnsChecks] = useState<Record<string, DnsCheckRecord>>({});
  const [saved, setSaved] = useState(false);
  const visible = rows.filter(d => d.host.includes(search.trim().toLowerCase()));
  const permanent = !!rows[0]?.permanent;
  const nonLocalHosts = rows.filter((d) => !d.host.endsWith(".localhost")).map((d) => d.host);
  const hostSignature = nonLocalHosts.join(",");

  useEffect(() => {
    if (!hostSignature) return;
    let active = true;
    const targets = hostSignature.split(",");
    void Promise.all(
      targets.map(async (host) => {
        try {
          const res = await api.checkDomainDns(app.id, host);
          const match = res.records.find((r) => r.host === host) ?? res.records[0];
          return match ? [host, match] as const : null;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, DnsCheckRecord> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      if (Object.keys(next).length > 0) {
        setDnsChecks((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      active = false;
    };
  }, [app.id, hostSignature]);

  async function refreshAllDns() {
    const [rawDns, ...checks] = await Promise.all([
      api.dns(app.id),
      ...nonLocalHosts.map(async (host) => {
        const res = await api.checkDomainDns(app.id, host);
        const match = res.records.find((r) => r.host === host) ?? res.records[0];
        return match ? ([host, match] as const) : null;
      }),
    ]);
    setDns(rawDns);
    const next: Record<string, DnsCheckRecord> = {};
    for (const entry of checks) {
      if (entry) next[entry[0]] = entry[1];
    }
    setDnsChecks(next);
  }

  async function save(next: DomainRecord[]) {
    await api.setDomains(app.id, next);
    await reload();
    setEdit(undefined);
    setDns({});
    setDnsChecks({});
    setSearch("");
    setSaved(true);
  }

  return <>
    <section className="min-w-0 rounded-2xl border border-b-2 bg-muted/50 p-1.5">
      <header className="flex flex-wrap items-center gap-2 px-2 py-2.5">
        <h2 className="mr-auto text-sm font-semibold">{t("domain.list")}</h2>
        <span role="status" className="text-xs text-muted-foreground">{saved && t("general.saved")}</span>
        <div className="order-last w-full sm:order-none sm:w-60">
          <SearchInput label={t("domain.search")} value={search} onChange={setSearch} />
        </div>
        <Button variant="outline" size="lg" disabled={busy || !rows.length} onClick={() => void run(refreshAllDns)}>
          <DIconGlobe />{"DNS"}
        </Button>
        <Button size="lg" disabled={busy} onClick={() => {setSaved(false); setEdit(rows.length)}}>
          <DIconPlus />{t("app.addDomain")}
        </Button>
      </header>
      <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
        {visible.length ? <table className="w-full text-center text-sm">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr className="*:px-3 *:py-3 *:font-medium">
              <th className="w-full min-w-56 text-left">{t("resource.domain")}</th>
              <th>{t("domain.upgrade")}</th><th>{t("domain.redirect")}</th>
              <th>{t("domain.port")}</th><th>{t("domain.index")}</th>
              <th className="min-w-32">{t("domain.dns")}</th><th>{t("overview.actions")}</th>
            </tr>
          </thead>
          <tbody>{visible.map(d => {
            const i = rows.indexOf(d);
            const url = app.links?.[i];
            const local = d.host.endsWith(".localhost");
            const ips = dns[d.host];
            const check = dnsChecks[d.host];
            return <tr key={d.host} className="border-t *:px-3 *:py-3">
              <td><div className="flex items-center gap-2 text-left">
                <DIconGlobe className="size-4 shrink-0 text-muted-foreground" />
                <a className="break-all underline decoration-border underline-offset-4 hover:text-primary" href={url} target="_blank" rel="noreferrer">{url ?? d.host}</a>
              </div></td>
              <td>{local || d.http ? t("domain.off") : "HTTP → HTTPS"}</td>
              <td className="break-all">{d.redirect ? rows[0].host : t("domain.off")}</td>
              <td>{d.redirect ? "—" : d.port || app.port}</td>
              <td>{d.noIndex ? "✕" : "✓"}</td>
              <td className="text-xs break-words">
                {local ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                    <DIconCheck className="size-3.5" />
                    {t("domain.local")}
                  </span>
                ) : check?.status === "verified" ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400" title={check.resolved.join(", ")}>
                    <DIconCheck className="size-3.5" />
                    {t("domain.statusVerified")}
                  </span>
                ) : check?.status === "proxied" ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400" title={check.resolved.join(", ")}>
                    <DIconCheck className="size-3.5" />
                    {t("domain.statusProxied")}
                  </span>
                ) : check?.status === "rejected" ? (
                  <span className="font-medium text-destructive" title={check.resolved.join(", ")}>
                    {t("domain.statusRejected")}
                  </span>
                ) : check?.status === "unverified" ? (
                  <span className="text-amber-600 dark:text-amber-400">{t("domain.statusUnverified")}</span>
                ) : ips === undefined ? (
                  "—"
                ) : (
                  ips?.join(", ") || t("domain.failed")
                )}
              </td>
              <td><Button variant="ghost" aria-label={t("domain.edit")+" "+d.host} disabled={busy} onClick={() => {setSaved(false);setEdit(i)}}>{"•••"}</Button></td>
            </tr>
          })}</tbody>
        </table> : <div className="space-y-2 px-4 py-8 text-center text-sm text-muted-foreground">
          <p>{rows.length ? t("domain.empty") : t("app.noDomain")}</p>
          {!rows.length && <RichText text={t("app.localDomain", {name: app.name})} />}
        </div>}
      </div>
    </section>
    <SettingsCard title={t("domain.redirects")}>
      <div>
        <div className="space-y-2 text-sm sm:w-1/2">
          <span>{t("domain.type")}</span>
          <ChoiceMenu label={t("domain.type")} className="flex h-10 w-full" disabled={!rows.length || busy}
            value={permanent ? "301" : "302"}
            options={[["302", t("domain.temporary")+" (302)"], ["301", t("domain.permanent")+" (301)"]]}
            onChange={v => void run(() => save([{...rows[0], permanent:v==="301"}, ...rows.slice(1)]))} />
        </div>
      </div>
    </SettingsCard>
    {edit !== undefined && <DomainDialog index={edit} save={save} close={() => setEdit(undefined)} />}
  </>;
}

function DomainSwitch({ label, detail, checked, onChange }: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/40">
      <span className="min-w-0 font-medium">
        {label}
        {detail && <span className="mt-0.5 block text-xs font-normal break-all text-muted-foreground">{detail}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span aria-hidden className="flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 transition-colors peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-checked:*:translate-x-4">
        <span className="size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform" />
      </span>
    </label>
  );
}

const wwwRecordType = "A (www)";
const wwwPrefix = "www.";
const dash = "—";

function DomainDialog({index, save, close}: {index:number; save:(rows:DomainRecord[])=>Promise<void>; close:()=>void}) {
  const {app} = useApp();
  const rows = app.domains ?? [];
  const t = useText();
  const [item, setItem] = useState(rows[index] ?? blank);
  const [port, setPort] = useState(item.port ? String(item.port) : "");
  const [dnsCheck, setDnsCheck] = useState<DnsCheckResult | null>(null);
  const [checkingDns, setCheckingDns] = useState(false);
  const [dnsError, setDnsError] = useState<ApiError | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const trimmedHost = item.host.trim().toLowerCase();
  const local = trimmedHost.endsWith(".localhost");
  const looksLikeDomain = trimmedHost.includes(".") && trimmedHost.length > 3;
  const patch = (change:Partial<DomainRecord>) => setItem({...item,...change});

  useEffect(() => {
    if (!looksLikeDomain) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void api
        .checkDomainDns(app.id, trimmedHost)
        .then((res) => {
          if (!active) return;
          setDnsCheck(res);
          setDnsError(null);
        })
        .catch(() => {
          // Background DNS preview stays quiet when offline or in minimal mocks.
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [app.id, looksLikeDomain, trimmedHost]);

  async function verifyDnsNow() {
    if (!looksLikeDomain) return;
    setCheckingDns(true);
    setDnsError(null);
    try {
      const res = await api.checkDomainDns(app.id, trimmedHost);
      setDnsCheck(res);
    } catch (err) {
      setDnsError(toApiError(err));
    } finally {
      setCheckingDns(false);
    }
  }

  async function copyValue(key: string, val: string) {
    if (!val) return;
    try {
      if (!(await copyToClipboard(val))) throw new Error("copy failed");
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }

  const apex = trimmedHost.startsWith(wwwPrefix) ? trimmedHost.slice(wwwPrefix.length) : trimmedHost;
  const previewRecords: DnsCheckRecord[] =
    dnsCheck && dnsCheck.host === trimmedHost
      ? dnsCheck.records
      : looksLikeDomain
        ? [
            { type: "A", host: apex, target: dnsCheck?.serverIp ?? "", resolved: [], status: "unverified" },
            { type: "A", host: `${wwwPrefix}${apex}`, target: dnsCheck?.serverIp ?? "", resolved: [], status: "unverified" },
          ]
        : [];

  async function submit() {
    const next = [...rows];
    next[index] = {...item, http: local || item.http, port: !port ? 0 : /^[1-9]\d{0,4}$/.test(port) ? Number(port) : -1};
    await save(next);
  }

  async function remove() {
    const next = rows.filter((_,i)=>i!==index);
    if (!index && next.length) next[0] = {...next[0], redirect:false, permanent:rows[0].permanent};
    await save(next);
  }

  const ip = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) ? location.hostname : "127.0.0.1";

  function generate(suffix: string) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    patch({ host: id + "." + suffix, http: true });
  }

  const generator = (
    <Menu.Root>
      <Menu.Trigger render={<Button type="button" size="lg" className="mr-auto" variant="outline" />}>
        {t("domain.generate")}
        <DIconChevronUpDown />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={5} className="z-50 outline-none">
          <Menu.Popup className={`min-w-[var(--anchor-width)] ${menuPopup}`}>
            {["localhost", "sslip.io", "nip.io", "traefik.me"].map(provider => (
              <Menu.Item key={provider} aria-label={provider} className={menuRow} onClick={() => generate(provider === "localhost" ? provider : ip + "." + provider)}>
                <DIconGlobe className="size-4 text-muted-foreground" />
                {provider}
                {provider !== "localhost" && <span className="ml-auto text-xs text-muted-foreground">{ip}</span>}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );

  return <FormDialog wide icon={DIconGlobe} title={t(rows[index] ? "domain.edit" : "app.addDomain")} text={t("domain.text")}
    submitLabel={t("action.save")} onSubmit={submit} onClose={close}
    footerAction={generator}
    deletion={rows[index] ? {label:t("domain.remove"),run:remove} : undefined}>
    {errors => <>
      <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)_7rem]">
        <div className="space-y-2 text-sm font-medium">
          <span className="block leading-none">{t("domain.protocol")}</span>
          <ChoiceMenu label={t("domain.protocol")} className="h-10 w-full" disabled={local}
            options={[["https","https"],["http","http"]]} value={local || item.http ? "http" : "https"}
            onChange={v => patch({ http:v==="http" })} />
        </div>
        <Field name="domain" label={t("resource.domain")} placeholder={t("resource.domainExample")} required autoCapitalize="none" spellCheck={false}
          value={item.host} onChange={e=>patch({host:e.target.value})} error={errors.domain} />
        <Field name="port" label={t("resource.port")} placeholder={String(app.port)} inputMode="numeric" value={port} onChange={e=>setPort(e.target.value)} error={errors.port} />
      </div>
      <Field name="path" label={t("domain.path")} hint={t("domain.hint")} placeholder={"/api/v3"} value={item.path} onChange={e=>patch({path:e.target.value})} error={errors.path} />
      {looksLikeDomain && (
        <div className="overflow-hidden rounded-xl border bg-muted/20">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium">
              <DIconGlobe className="size-3.5 text-muted-foreground" />
              <span>{t("domain.dnsRecordsTitle")}</span>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={checkingDns} onClick={() => void verifyDnsNow()}>
              {checkingDns ? t("domain.checkingDns") : t("domain.checkDns")}
            </Button>
          </div>
          {dnsError && (
            <div className="px-3.5 pt-2.5">
              <FormError problem={dnsError} />
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr className="*:px-3.5 *:py-2 *:font-medium">
                  <th>{t("domain.recordType")}</th>
                  <th>{t("domain.recordHost")}</th>
                  <th>{t("domain.serverIp")}</th>
                  <th className="text-right">{t("domain.recordStatus")}</th>
                </tr>
              </thead>
              <tbody className="divide-y bg-card">
                {previewRecords.map((rec, rowIdx) => {
                  const typeLabel = rowIdx === 1 ? wwwRecordType : rec.type;
                  const statusLabel =
                    rec.status === "verified"
                      ? t("domain.statusVerified")
                      : rec.status === "proxied"
                        ? t("domain.statusProxied")
                        : rec.status === "rejected"
                          ? t("domain.statusRejected")
                          : t("domain.statusUnverified");
                  const dotClass =
                    rec.status === "verified"
                      ? "bg-emerald-500"
                      : rec.status === "proxied"
                        ? "bg-emerald-500"
                        : rec.status === "rejected"
                          ? "bg-destructive"
                          : "bg-amber-500";
                  const textClass =
                    rec.status === "verified"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : rec.status === "proxied"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : rec.status === "rejected"
                          ? "text-destructive"
                          : "text-amber-600 dark:text-amber-400";
                  return (
                    <tr key={rec.host} className="*:px-3.5 *:py-2.5">
                      <td className="font-mono font-semibold whitespace-nowrap">{typeLabel}</td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono break-all">{rec.host}</span>
                          <button
                            type="button"
                            aria-label={t(copiedKey === `h-${rec.host}` ? "twoFactor.copied" : "twoFactor.copy")}
                            onClick={() => void copyValue(`h-${rec.host}`, rec.host)}
                            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            {copiedKey === `h-${rec.host}` ? <DIconCheck className="size-3 text-primary" /> : <DIconCopy className="size-3" />}
                          </button>
                        </div>
                      </td>
                      <td>
                        {rec.target ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono">{rec.target}</span>
                            <button
                              type="button"
                              aria-label={t(copiedKey === `t-${rec.host}` ? "twoFactor.copied" : "twoFactor.copy")}
                              onClick={() => void copyValue(`t-${rec.host}`, rec.target)}
                              className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              {copiedKey === `t-${rec.host}` ? <DIconCheck className="size-3 text-primary" /> : <DIconCopy className="size-3" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">{dash}</span>
                        )}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <span className={cn("inline-flex items-center gap-1.5 font-medium", textClass)}>
                          <span className={cn("size-2 rounded-full", dotClass)} />
                          {statusLabel}
                        </span>
                        {rec.status === "rejected" && rec.resolved.length > 0 && (
                          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{rec.resolved[0]}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="divide-y overflow-hidden rounded-xl border">
        <DomainSwitch label={t("domain.index")} checked={!item.noIndex} onChange={checked => patch({noIndex: !checked})} />
        {index > 0 && <DomainSwitch label={t("domain.to")} detail={rows[0].host} checked={item.redirect} onChange={checked => patch({redirect: checked})} />}
      </div>
    </>}
  </FormDialog>;
}
